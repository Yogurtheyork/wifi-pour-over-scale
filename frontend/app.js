import { brewView, schedule, formatTime, START_DELTA, COUNTDOWN_SECS } from './brew-logic.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// ---------- 狀態 ----------

const scale = { grams: null, online: false, stale: true, wsOpen: false };
let recipes = [];
let recipe = null;
let screen = 'list';
let brew = null; // { status:'armed'|'running', baseline, elapsed, lastTick, reached, prevPhase, prevStep, lastCount }

const scaleOk = () => scale.wsOpen && scale.online && !scale.stale && scale.grams !== null;

// ---------- 後端連線 ----------

let ws;
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { scale.wsOpen = true; renderConn(); };
  ws.onclose = () => { scale.wsOpen = false; renderConn(); setTimeout(connect, 1000); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.type === 'weight') { scale.grams = m.grams; scale.stale = false; }
    if (m.type === 'status') { scale.online = m.online; scale.stale = m.stale; }
    renderConn();
  };
}

function renderConn() {
  const c = $('conn');
  const ok = scaleOk();
  c.className = `conn ${ok ? 'on' : 'off'}`;
  c.textContent = !scale.wsOpen ? '後端未連線' : ok ? '秤已連線' : '秤離線';
  $('start').disabled = !ok;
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

function show(name) {
  screen = name;
  for (const s of ['list', 'detail', 'brew', 'done']) $(`screen-${s}`).hidden = s !== name;
  $('back').hidden = name !== 'detail';
  $('title').textContent = name === 'list' ? '手沖咖啡秤' : recipe.name;
}

function renderList() {
  const box = $('recipes');
  box.replaceChildren();
  for (const r of recipes) {
    const total = r.steps.reduce((a, s) => a + s.grams, 0);
    const secs = r.steps.reduce((a, s) => a + s.wait, 0);
    const b = el('button', 'recipe');
    b.append(el('span', 'name', r.name), el('span', 'info', `${r.steps.length} 段・共 ${total} g・最後一段在 ${formatTime(secs)} 開始`));
    b.onclick = () => { recipe = r; renderDetail(); show('detail'); };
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

  const list = $('detail-steps');
  list.replaceChildren();
  for (const s of schedule(recipe)) {
    const li = el('li');
    li.append(el('span', 't', formatTime(s.start)), el('span', 'g', `注水 ${s.grams} g`), el('span', 'c', `倒到 ${s.target} g`));
    list.append(li);
  }
}

// ---------- 沖煮 ----------

async function startBrew() {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  keepAwake(true);
  brew = { status: 'taring', baseline: 0, elapsed: 0, lastTick: 0, reached: -1, prevPhase: null, prevStep: -1, lastCount: null };
  $('dots').replaceChildren(...recipe.steps.map(() => el('i')));
  show('brew');
  renderBrew();
  await post('/api/tare');
  // 等歸零後的新讀數進來，再記下基準
  setTimeout(() => {
    if (!brew || brew.status !== 'taring') return;
    brew.baseline = scale.grams ?? 0;
    brew.status = 'armed';
  }, 700);
}

function endBrew() {
  brew = null;
  keepAwake(false);
}

function tick() {
  if (screen === 'detail') $('detail-grams').textContent = scale.grams === null ? '--' : scale.grams.toFixed(1);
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

  const v = brewView(recipe, brew.elapsed, grams);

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
  endBrew();
  beep(1320, 600); buzz([200, 100, 200, 100, 400]);
  $('done-grams').textContent = grams.toFixed(0);
  $('done-time').textContent = `用時 ${formatTime(seconds)}`;
  $('done-saved').textContent = '';
  show('done');
  // 等水流停下來再記最終重量
  setTimeout(async () => {
    const totalGrams = scale.grams === null ? grams : Math.round(scale.grams * 10) / 10;
    $('done-grams').textContent = totalGrams.toFixed(0);
    try {
      await post('/api/brews', { recipeId: id, recipeName: name, totalGrams, seconds });
      $('done-saved').textContent = '已存一筆沖煮紀錄';
    } catch { $('done-saved').textContent = '紀錄沒有存成功'; }
  }, 2000);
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

$('back').onclick = () => show('list');
$('start').onclick = startBrew;
$('abort').onclick = () => { endBrew(); show('detail'); };
$('again').onclick = () => show('list');

connect();
setInterval(tick, 100);
api('/api/recipes').then((r) => { recipes = r; renderList(); }).catch(() => { $('recipes').replaceChildren(el('p', 'hint', '讀不到配方，後端有開嗎？')); });
