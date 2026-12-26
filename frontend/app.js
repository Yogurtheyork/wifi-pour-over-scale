import { brewView, schedule, formatTime, START_DELTA, COUNTDOWN_SECS, STOP_TOLERANCE, MAX_STOP_TOLERANCE, parseTolerance } from './brew-logic.js';
import { brewChart } from './chart.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// ---------- 狀態 ----------

const scale = { grams: null, online: false, stale: true, wsOpen: false, stable: null, tare: null, info: null };
let recipes = [];
let recipe = null;
let screen = 'list';
let brew = null; // { status:'taring'|'armed'|'running', baseline, elapsed, lastTick, reached, prevPhase, prevStep, lastCount, curve }
let navStack = []; // 返回鍵用：之前看過的畫面
let lastBrewId = null;
let entry = null;  // 日記單筆畫面正在看的那筆
let taring = false; // 首頁歸零進行中，避免連按
let waiters = []; // 等某個條件成立的 Promise（例如歸零完成）

// 等到 cond() 成立或逾時；每收到一筆秤的資料檢查一次
function waitFor(cond, ms) {
  return new Promise((resolve) => {
    const w = { cond, resolve };
    waiters.push(w);
    setTimeout(() => { waiters = waiters.filter((x) => x !== w); resolve(false); }, ms);
  });
}

const scaleOk = () => scale.wsOpen && scale.online && !scale.stale && scale.grams !== null;

// ---------- 後端連線 ----------

let ws;
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { scale.wsOpen = true; renderConn(); };
  ws.onclose = () => { scale.wsOpen = false; renderConn(); setTimeout(connect, 1000); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'weight') {
      Object.assign(scale, { grams: m.grams, stale: false, stable: m.stable ?? null, tare: m.tare ?? null });
      waiters = waiters.filter((w) => (w.cond() ? (w.resolve(true), false) : true));
    }
    if (m.type === 'status') { scale.online = m.online; scale.stale = m.stale; }
    if (m.type === 'info') { scale.info = m; renderInfo(); }
    renderConn();
  };
}

function renderConn() {
  const c = $('conn');
  const ok = scaleOk();
  c.className = `conn ${ok ? 'on' : 'off'}`;
  c.textContent = !scale.wsOpen ? '後端未連線' : ok ? '秤已連線' : '秤離線';
  $('start').disabled = !ok;
  $('set-tare').disabled = !ok;
  // 首頁歸零：資料短暫中斷時仍可按，指令會等網路恢復後送到秤
  $('home-tare').disabled = taring || !(scale.wsOpen && scale.online);
  $('home-grams').textContent = scale.grams === null ? '--' : scale.grams.toFixed(1);
  $('home-grams').parentElement.classList.toggle('stale', !ok);
  $('set-calibrate').disabled = !ok;
}

// 實機（韌體回報 fw）就藏起模擬倒水按鈕
const isSimulator = () => !scale.info || scale.info.fw === 'simulator';

function renderInfo() {
  const i = scale.info;
  const box = $('set-info');
  box.replaceChildren();
  const add = (k, v) => box.append(el('dt', '', k), el('dd', '', v));
  if (!i) { add('秤', '還沒收到秤的資訊'); return; }
  add('韌體', i.fw);
  add('校正', i.calibrated ? `已校正（係數 ${Number(i.factor).toFixed(2)}）` : '還沒校正，重量不準');
  if (i.ip) add('IP', i.ip);
  if (i.rssi !== undefined) add('Wi-Fi 訊號', `${i.rssi} dBm${i.rssi > -60 ? '（好）' : i.rssi > -75 ? '（普通）' : '（弱）'}`);
  $('sim-pour').hidden = !isSimulator();
}

const api = (path, opts) => fetch(path, opts).then((r) => r.json());
const post = (path, body) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

// ---------- 聲音、震動、螢幕常亮 ----------

let audio = null;
function beep(freq = 880, ms = 120) {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = freq;
  o.connect(g); g.connect(audio.destination);
  g.gain.setValueAtTime(0.25, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + ms / 1000);
  o.start(); o.stop(audio.currentTime + ms / 1000);
}
const buzz = (pattern) => { if (navigator.vibrate) navigator.vibrate(pattern); };

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* 非 HTTPS 或瀏覽器不支援時就算了 */ }
}

// ---------- 畫面切換 ----------

const SCREENS = ['list', 'detail', 'brew', 'done', 'settings', 'journal', 'entry'];

// go：往前一層（返回鍵會回來）；show：直接切換並清掉返回紀錄
function go(name) { if (screen !== name) navStack.push(screen); show(name, true); }
function goBack() { show(navStack.pop() || 'list', true); }

function show(name, keepStack = false) {
  if (!keepStack) navStack = [];
  screen = name;
  for (const s of SCREENS) $(`screen-${s}`).hidden = s !== name;
  $('back').hidden = !navStack.length || name === 'brew';
  $('settings-btn').hidden = name === 'brew' || name === 'settings';
  const titles = { list: '手沖咖啡秤', settings: '秤設定', journal: '沖煮日記', entry: entry ? entry.recipeName : '日記' };
  $('title').textContent = titles[name] || recipe.name;
  if (name === 'journal') loadJournal();
  if (name === 'list') refreshJournalCount();
}

function renderList() {
  const box = $('recipes');
  box.replaceChildren();
  for (const r of recipes) {
    const total = r.steps.reduce((a, s) => a + s.grams, 0);
    const secs = r.steps.reduce((a, s) => a + s.wait, 0);
    const b = el('button', 'recipe');
    b.append(el('span', 'name', r.name), el('span', 'info', `${r.steps.length} 段・共 ${total} g・最後一段在 ${formatTime(secs)} 開始`));
    b.onclick = () => { recipe = r; renderDetail(); go('detail'); };
    box.append(b);
  }
  if (!recipes.length) box.append(el('p', 'hint', '沒有配方'));
}

function renderDetail() {
  const meta = $('detail-meta');
  meta.replaceChildren();
  const add = (label, v, unit = '') => { if (v !== undefined) meta.append(el('span', '', `${label} ${v}${unit}`)); };
  add('粉', recipe.dose, ' g'); add('水', recipe.water, ' g'); add('粉水比', recipe.ratio);
  add('研磨', recipe.grind); add('水溫', recipe.tempC, ' °C');
  $('detail-note').textContent = recipe.note || '';
  // 這杯的設定：豆子記上一次填的；粉量、研磨、水溫記這個配方上一次的，沒有就用配方建議值
  const last = JSON.parse(localStorage.getItem(`setup:${recipe.id}`) || '{}');
  $('in-beans').value = localStorage.getItem('beans') || '';
  $('in-dose').value = last.dose ?? recipe.dose ?? '';
  $('in-grind').value = last.grind ?? recipe.grind ?? '';
  $('in-temp').value = last.tempC ?? recipe.tempC ?? '';

  const list = $('detail-steps');
  list.replaceChildren();
  for (const s of schedule(recipe)) {
    const li = el('li');
    li.append(el('span', 't', formatTime(s.start)), el('span', 'g', `注水 ${s.grams} g`), el('span', 'c', `倒到 ${s.target} g`));
    list.append(li);
  }
}

// ---------- 沖煮 ----------

function readSetup() {
  const setup = { beans: $('in-beans').value.trim(), dose: $('in-dose').value, grind: $('in-grind').value.trim(), tempC: $('in-temp').value };
  localStorage.setItem('beans', setup.beans);
  localStorage.setItem(`setup:${recipe.id}`, JSON.stringify({ dose: setup.dose, grind: setup.grind, tempC: setup.tempC }));
  return setup;
}

async function startBrew() {
  const setup = readSetup();
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  keepAwake(true);
  brew = { status: 'taring', baseline: 0, elapsed: 0, lastTick: 0, reached: -1, prevPhase: null, prevStep: -1, lastCount: null, curve: [], lastSample: -1, setup, tolerance: stopTolerance() };
  const me = brew;
  $('dots').replaceChildren(...recipe.steps.map(() => el('i')));
  show('brew');
  renderBrew();
  const tareBefore = scale.tare;
  await post('/api/tare');
  // 秤每歸零一次 tare 計數 +1；等看到新的計數，代表之後的讀數都是歸零後的
  // （舊韌體沒有計數，就照舊等 0.7 秒）
  if (tareBefore === null) await new Promise((r) => setTimeout(r, 700));
  else await waitFor(() => scale.tare !== tareBefore, 3000);
  if (brew !== me || brew.status !== 'taring') return;
  brew.baseline = scale.grams ?? 0;
  brew.status = 'armed';
}

function endBrew() {
  brew = null;
  keepAwake(false);
}

function tick() {
  if (screen === 'detail') $('detail-grams').textContent = scale.grams === null ? '--' : scale.grams.toFixed(1);
  if (screen === 'settings') {
    $('set-grams').textContent = scale.grams === null ? '--' : scale.grams.toFixed(1);
    const st = $('set-stable');
    st.hidden = scale.stable === null;
    st.className = `stable ${scale.stable ? 'on' : ''}`;
    st.textContent = scale.stable ? '穩定' : '變動中';
  }
  if (screen !== 'brew' || !brew) return;

  const now = performance.now();
  const ok = scaleOk();
  const grams = Math.max(0, (scale.grams ?? 0) - brew.baseline);

  if (brew.status === 'armed' && ok && grams >= START_DELTA) {
    brew.status = 'running';
    brew.lastTick = now;
    beep(660, 150);
  }
  if (brew.status === 'running') {
    if (ok) brew.elapsed += (now - brew.lastTick) / 1000; // 秤沒資料時時間不走
    brew.lastTick = now;
    // 每 0.5 秒記一筆重量曲線，存紀錄和給 AI 分析用
    if (ok && brew.elapsed - brew.lastSample >= 0.5) {
      brew.lastSample = brew.elapsed;
      brew.curve.push([Math.round(brew.elapsed * 10) / 10, Math.round(grams * 10) / 10]);
    }
  }
  renderBrew(grams, ok);
}

function renderBrew(grams = 0, ok = true) {
  const root = $('screen-brew');
  $('paused').hidden = ok || brew.status === 'taring';

  if (brew.status !== 'running') {
    root.dataset.phase = 'armed';
    $('brew-step').textContent = `第 1 / ${recipe.steps.length} 段`;
    $('brew-time').textContent = '0:00';
    $('brew-msg').textContent = brew.status === 'taring' ? '歸零中…' : '開始注水';
    $('brew-big').textContent = grams.toFixed(1);
    $('brew-unit').textContent = 'g';
    $('brew-sub').textContent = `第一段倒到 ${recipe.steps[0].grams} g`;
    $('brew-foot').textContent = '偵測到重量增加就開始計時';
    $('brew-bar').style.width = '0%';
    return;
  }

  const v = brewView(recipe, brew.elapsed, grams, brew.tolerance);

  if (v.phase === 'done') return finishBrew(grams);

  // 達標後重量小幅跳動不要又跳回「注水」
  if (v.step !== brew.prevStep) brew.reached = -1;
  if (v.phase === 'wait') brew.reached = v.step;
  const phase = (v.phase === 'pour' || v.phase === 'near') && brew.reached === v.step ? 'wait' : v.phase;

  // 提示音與震動只在狀態改變時發一次
  if (v.step !== brew.prevStep && brew.prevStep !== -1) { beep(1320, 350); buzz(300); }
  if (phase !== brew.prevPhase) {
    if (phase === 'near') { beep(880, 120); buzz(80); }
    if (phase === 'wait') { beep(440, 400); buzz([150, 80, 150]); }
  }
  const count = phase === 'countdown' ? Math.ceil(v.toNext) : null;
  if (count !== null && count !== brew.lastCount && count >= 1) { beep(990, 100); buzz(50); }
  brew.lastCount = count;
  brew.prevPhase = phase;
  brew.prevStep = v.step;

  root.dataset.phase = phase;
  $('brew-step').textContent = `第 ${v.step + 1} / ${v.stepCount} 段`;
  $('brew-time').textContent = formatTime(brew.elapsed);
  [...$('dots').children].forEach((d, i) => { d.className = i < v.step ? 'past' : i === v.step ? 'now' : ''; });

  const msg = { pour: '注水', near: '準備停', wait: '停', countdown: '準備注水' }[phase];
  $('brew-msg').textContent = msg;

  if (phase === 'countdown') {
    $('brew-big').textContent = Math.max(1, Math.min(COUNTDOWN_SECS, count));
    $('brew-unit').textContent = '';
    $('brew-sub').textContent = `下一段倒到 ${v.target + recipe.steps[v.step + 1].grams} g`;
  } else {
    $('brew-big').textContent = grams.toFixed(1);
    $('brew-unit').textContent = `g　／　倒到 ${v.target} g`;
    $('brew-sub').textContent = phase === 'wait'
      ? (v.toNext === null ? '' : `${Math.ceil(v.toNext)} 秒後下一段`)
      : `還差 ${v.remaining.toFixed(0)} g`;
  }

  const stepStart = v.target - v.stepGrams;
  const pct = Math.max(0, Math.min(1, (grams - stepStart) / v.stepGrams)) * 100;
  $('brew-bar').style.width = `${pct}%`;
  $('brew-foot').textContent = v.toNext === null ? `最後一段・總共 ${v.total} g` : `下一段 ${formatTime(v.toNext)} 後開始`;
}

function finishBrew(grams) {
  const seconds = Math.round(brew.elapsed);
  const name = recipe.name;
  const id = recipe.id;
  const curve = brew.curve;
  const t0 = brew.elapsed;
  const baseline = brew.baseline;
  const setup = brew.setup;
  const stopTolerance = brew.tolerance;
  endBrew();
  $('open-entry').hidden = true;
  beep(1320, 600); buzz([200, 100, 200, 100, 400]);
  $('done-grams').textContent = grams.toFixed(0);
  $('done-time').textContent = `用時 ${formatTime(seconds)}`;
  $('done-saved').textContent = '';
  show('done');
  // 等水流停下來再記最終重量
  setTimeout(async () => {
    const totalGrams = scale.grams === null ? grams : Math.round(Math.max(0, scale.grams - baseline) * 10) / 10;
    $('done-grams').textContent = totalGrams.toFixed(0);
    curve.push([Math.round((t0 + 2) * 10) / 10, totalGrams]);
    try {
      const saved = await post('/api/brews', { recipeId: id, recipeName: name, totalGrams, seconds, curve, stopTolerance, ...setup });
      lastBrewId = saved.id;
      $('done-saved').textContent = '已記進沖煮日記';
      $('open-entry').hidden = false;
    } catch { $('done-saved').textContent = '紀錄沒有存成功'; }
  }, 2000);
}

// ---------- 沖煮日記 ----------

const TASTES = ['剛好', '偏酸', '偏苦', '太淡', '太濃', '澀', '甜感不足'];
const fmtDate = (iso) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const starText = (r) => (r ? '★'.repeat(r) + '☆'.repeat(5 - r) : '');

async function refreshJournalCount() {
  try {
    const j = await api('/api/brews');
    $('journal-count').textContent = j.stats.cups ? `已經記了 ${j.stats.cups} 杯・本週 ${j.stats.thisWeek} 杯` : '還沒有紀錄，沖完一杯會自動記下來';
  } catch { /* 後端沒開時不顯示 */ }
}

async function loadJournal() {
  const list = $('j-list');
  let j;
  try { j = await api('/api/brews'); } catch { list.replaceChildren(el('p', 'hint', '讀不到日記，後端有開嗎？')); return; }
  const stat = (v, label) => { const d = el('div'); d.append(el('b', '', v), el('span', '', label)); return d; };
  $('j-stats').replaceChildren(stat(j.stats.cups, '總杯數'), stat(j.stats.thisWeek, '最近 7 天'), stat(j.stats.avgRating ?? '-', '平均評分'));
  list.replaceChildren();
  for (const it of j.items) {
    const b = el('button', 'recipe entry-item');
    const top = el('span', 'top');
    top.append(el('span', 'name', it.recipeName || '（未命名配方）'), el('span', 'rate', starText(it.rating)));
    const bits = [fmtDate(it.at), `${Math.round(it.totalGrams)} g`, formatTime(it.seconds)];
    if (it.beans) bits.push(it.beans);
    if (it.tags.length) bits.push(it.tags.join('、'));
    if (it.hasFeedback) bits.push('有 AI 建議');
    b.append(top, el('span', 'info', bits.join('・')));
    b.onclick = () => openEntry(it.id);
    list.append(b);
  }
  if (!j.items.length) list.append(el('p', 'hint', '還沒有紀錄。選一個配方沖一杯，完成後會自動記進來。'));
}

async function openEntry(id) {
  try { entry = await api(`/api/brews/${id}`); } catch { return; }
  if (entry.error) return;
  renderEntry();
  go('entry');
}

let entryRating = null;
const entryTags = new Set();

function renderEntry() {
  const e = entry;
  const meta = $('e-meta');
  meta.replaceChildren();
  for (const t of [fmtDate(e.at), `總水量 ${Math.round(e.totalGrams)} g`, `用時 ${formatTime(e.seconds)}`]) meta.append(el('span', '', t));

  brewChart($('e-chart'), e.curve, e.recipe);

  // 每段表格（也是圖表的文字版）
  const tbl = $('e-steps');
  tbl.replaceChildren();
  if (e.summary) {
    const head = el('tr');
    for (const h of ['段', '目標', '開始', '達標', '流速', '超倒']) head.append(el('th', '', h));
    tbl.append(head);
    for (const s of e.summary.steps) {
      const tr = el('tr');
      const over = el('td', Math.abs(s.overshootGrams) >= 5 ? 'warn' : '', `${s.overshootGrams > 0 ? '+' : ''}${s.overshootGrams} g`);
      tr.append(el('td', '', `${s.step}`), el('td', '', `${s.targetGrams} g`), el('td', '', formatTime(s.plannedStart)),
        el('td', '', s.reachedAt === null ? '沒到' : formatTime(s.reachedAt)),
        el('td', '', s.flowGramsPerSec === null ? '-' : `${s.flowGramsPerSec} g/s`), over);
      tbl.append(tr);
    }
  }

  $('e-beans').value = e.beans || '';
  $('e-dose').value = e.dose ?? '';
  $('e-grind').value = e.grind || '';
  $('e-temp').value = e.tempC ?? '';
  $('e-taste').value = e.taste?.text || '';
  $('e-notes').value = e.notes || '';
  entryRating = e.rating ?? null;
  entryTags.clear();
  (e.taste?.tags || []).forEach((t) => entryTags.add(t));
  renderStars();
  $('e-tags').replaceChildren(...TASTES.map((t) => {
    const b = el('button', entryTags.has(t) ? 'on' : '', t);
    b.onclick = () => { entryTags.has(t) ? entryTags.delete(t) : entryTags.add(t); b.classList.toggle('on', entryTags.has(t)); };
    return b;
  }));
  $('e-msg').textContent = '';
  const fb = $('e-fb');
  fb.hidden = !e.feedback;
  fb.className = 'fb-out';
  fb.textContent = e.feedback ? e.feedback.text : '';
  $('e-ask').textContent = e.feedback ? '再問一次 AI' : '請 AI 給建議';
}

function renderStars() {
  $('e-stars').replaceChildren(...[1, 2, 3, 4, 5].map((n) => {
    const b = el('button', entryRating >= n ? 'on' : '', '★');
    b.setAttribute('aria-label', `${n} 分`);
    b.onclick = () => { entryRating = entryRating === n ? null : n; renderStars(); };
    return b;
  }));
}

const entryForm = () => ({
  beans: $('e-beans').value, dose: $('e-dose').value, grind: $('e-grind').value, tempC: $('e-temp').value,
  rating: entryRating, notes: $('e-notes').value, taste: { tags: [...entryTags], text: $('e-taste').value },
});

async function saveEntry() {
  const r = await fetch(`/api/brews/${entry.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entryForm()) });
  if (r.ok) { entry = await r.json(); $('e-msg').textContent = '已存檔'; } else $('e-msg').textContent = '沒有存成功';
}

async function askFeedback() {
  const btn = $('e-ask');
  const out = $('e-fb');
  btn.disabled = true;
  btn.textContent = 'AI 分析中…';
  $('e-msg').textContent = '會參考這個配方前幾次的紀錄';
  try {
    const r = await fetch(`/api/brews/${entry.id}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entryForm()) });
    const body = await r.json();
    out.className = `fb-out ${r.ok ? '' : 'err'}`;
    out.textContent = r.ok ? body.text : body.error || '沒有拿到建議';
    if (r.ok) entry.feedback = body;
    $('e-msg').textContent = '';
  } catch {
    out.className = 'fb-out err';
    out.textContent = '連不上後端';
  }
  out.hidden = false;
  btn.disabled = false;
  btn.textContent = '再問一次 AI';
}

async function deleteEntry() {
  if (!confirm('確定刪除這筆沖煮紀錄？')) return;
  await fetch(`/api/brews/${entry.id}`, { method: 'DELETE' });
  entry = null;
  goBack();
}

// ---------- 秤設定 ----------

// 離目標幾克就顯示「停」，記在這支手機的瀏覽器裡
function stopTolerance() { return parseTolerance(localStorage.getItem('stopTolerance')) ?? STOP_TOLERANCE; }

function saveTolerance() {
  const n = parseTolerance($('set-tolerance').value);
  if (n === null) { $('tolerance-msg').textContent = `請輸入 0 到 ${MAX_STOP_TOLERANCE} 之間的數字`; return; }
  localStorage.setItem('stopTolerance', String(n));
  $('tolerance-msg').textContent = `已存檔，離目標 ${n} g 以內就顯示「停」`;
}
$('set-tolerance').value = stopTolerance();
$('set-tolerance').onchange = saveTolerance;

async function settingsTare() {
  $('set-msg').textContent = '歸零中…';
  const before = scale.tare;
  await post('/api/tare');
  const ok = before === null ? true : await waitFor(() => scale.tare !== before, 3000);
  $('set-msg').textContent = ok ? '已歸零' : '秤沒有回應，檢查連線';
}

async function homeTare() {
  taring = true;
  renderConn();
  $('home-msg').textContent = '歸零中…';
  const before = scale.tare;
  let ok = false;
  try {
    const res = await post('/api/tare');
    ok = !res.error && (before === null || await waitFor(() => scale.tare !== before, 8000));
  } catch { /* 後端連不上，當作失敗 */ }
  taring = false;
  renderConn();
  $('home-msg').textContent = ok ? '已歸零' : '秤沒有回應，請再按一次';
  if (ok) setTimeout(() => { if ($('home-msg').textContent === '已歸零') $('home-msg').textContent = ''; }, 3000);
}

async function settingsCalibrate() {
  const g = Number($('set-known').value);
  if (!(g > 0)) { $('set-msg').textContent = '先輸入秤上物品的重量'; return; }
  if (scale.stable === false) { $('set-msg').textContent = '數字還在跳，等穩定再按'; return; }
  $('set-msg').textContent = '校正中，不要碰秤…';
  const res = await post('/api/calibrate', { grams: g });
  if (res.error) { $('set-msg').textContent = res.error; return; }
  // 校正完成後讀數應該接近輸入的重量
  const ok = await waitFor(() => Math.abs((scale.grams ?? 0) - g) < Math.max(0.5, g * 0.005), 4000);
  $('set-msg').textContent = ok ? `校正完成，現在顯示 ${scale.grams.toFixed(1)} g` : '秤沒有回應，或讀數和輸入差很多：確認先歸零、東西有放穩';
}

// ---------- 模擬倒水（硬體到之前用） ----------
// 按住時每 150 ms 請後端叫模擬秤加水；放開就停。每次指令只維持 400 ms，
// 所以就算「放開」沒被偵測到，水也會自己停。

let simTimer = null;
const simBtn = $('sim-pour');
function simStart(ev) {
  ev.preventDefault();
  if (simTimer) return;
  simBtn.classList.add('down');
  const send = () => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'sim_pour' })); };
  send();
  simTimer = setInterval(send, 150);
}
function simStop() {
  clearInterval(simTimer);
  simTimer = null;
  simBtn.classList.remove('down');
}
simBtn.addEventListener('pointerdown', (ev) => { simBtn.setPointerCapture(ev.pointerId); simStart(ev); });
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) simBtn.addEventListener(name, simStop);
simBtn.addEventListener('contextmenu', (ev) => ev.preventDefault());
window.addEventListener('blur', simStop);

// ---------- 啟動 ----------

$('back').onclick = goBack;
$('settings-btn').onclick = () => { renderInfo(); $('set-msg').textContent = ''; go('settings'); };
$('open-journal').onclick = () => go('journal');
$('open-entry').onclick = () => { navStack = []; openEntry(lastBrewId); };
$('e-save').onclick = saveEntry;
$('e-ask').onclick = askFeedback;
$('e-delete').onclick = deleteEntry;
$('set-tare').onclick = settingsTare;
$('home-tare').onclick = homeTare;
$('set-calibrate').onclick = settingsCalibrate;
$('start').onclick = startBrew;
$('abort').onclick = () => { endBrew(); show('list'); go('detail'); };
$('again').onclick = () => show('list');

connect();
setInterval(tick, 100);
api('/api/recipes').then((r) => { recipes = r; renderList(); }).catch(() => { $('recipes').replaceChildren(el('p', 'hint', '讀不到配方，後端有開嗎？')); });
refreshJournalCount();
