// 後端：訂閱秤的 MQTT 訊息，用 WebSocket 即時推給前端，並提供 REST API。
//
//   cd backend && npm install && npm start
//   MQTT_URL=mqtt://localhost:1883 SCALE_ID=14 PORT=3000 npm start
//
// 後端不知道也不在乎資料來自模擬秤還是 Arduino，只認 topic 與 JSON 格式。
//
// WebSocket  ws://<host>:3000/ws
//   後端 → 前端：{"type":"weight","grams":123.4,"seq":42,"ms":123456,"stable":true,"tare":3,"at":<後端收到的時間>}
//                {"type":"status","online":true|false,"stale":true|false}
//                {"type":"info","fw":"esp32-1.0","factor":...,"calibrated":true,"ip":"...","rssi":-60}
//   前端 → 後端：{"type":"sim_pour"}  叫模擬秤加水（只有模擬秤會理）
// REST
//   GET  /api/state       最新重量與連線狀態
//   POST /api/tare        對秤送出歸零指令
//   POST /api/calibrate   {"grams":100}：秤上現在放的東西是 100 g，用它校正（要先歸零）
//   GET  /api/recipes     配方清單（預設配方在 recipes.json，第一次啟動時載入）
//   POST /api/recipes     新增配方  {"name":"...", "steps":[{"grams":40,"wait":30}, ...]}
//   沖煮日記（journal.js）
//   GET    /api/brews            日記清單（新到舊，只有摘要）＋統計 {"stats":{...},"items":[...]}
//   POST   /api/brews            存一筆（前端沖煮完成時呼叫）{"recipeId","totalGrams","seconds","curve":[[秒,克],...],"beans","dose","grind","tempC"}
//   GET    /api/brews/:id        單筆完整內容（含重量曲線、每段整理、AI 建議）
//   PATCH  /api/brews/:id        補寫日記 {"beans","dose","grind","tempC","rating":1-5,"notes","taste":{"tags":[],"text":""}}
//   DELETE /api/brews/:id        刪掉一筆
//   POST   /api/brews/:id/feedback  請 Claude 依這次沖煮（和同配方前幾次）給建議（需要 API 金鑰，見 feedback.js）

const http = require('http');
const fs = require('fs');
const path = require('path');
const mqtt = require('mqtt');
const { WebSocketServer } = require('ws');

// backend/.env（不進 git）：ANTHROPIC_API_KEY=...
try { process.loadEnvFile(path.join(__dirname, '.env')); } catch { /* 沒有 .env 就算了 */ }
const { brewFeedback, FeedbackError } = require('./feedback');
const { summarizeBrew } = require('./brew-summary');
const { cleanEntry, listItem, previousBrews, stats } = require('./journal');

const MQTT_URL = process.env.MQTT_URL || 'mqtt://localhost:1883';
const SCALE_ID = process.env.SCALE_ID || '14';
const PORT = Number(process.env.PORT || 3000);
const STALE_MS = 2000; // 超過 2 秒沒有新重量就視為資料中斷
const DATA_FILE = path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, '..', 'frontend');

const T = {
  weight: `scale/${SCALE_ID}/weight`,
  status: `scale/${SCALE_ID}/status`,
  info: `scale/${SCALE_ID}/info`,
  cmd: `scale/${SCALE_ID}/cmd`,
};

// ---------- 狀態與存檔 ----------

const state = { grams: null, seq: null, ms: null, stable: null, tare: null, at: 0, online: false, info: null };

function loadData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { recipes: JSON.parse(fs.readFileSync(path.join(__dirname, 'recipes.json'), 'utf8')), brews: [] }; }
}
const data = loadData();
const save = () => fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));

const isStale = () => Date.now() - state.at > STALE_MS;

// ---------- MQTT ----------

const mq = mqtt.connect(MQTT_URL, { clientId: `backend-${SCALE_ID}-${process.pid}`, reconnectPeriod: 1000 });

mq.on('connect', () => {
  console.log(`[後端] 已連線 MQTT ${MQTT_URL}，訂閱 scale/${SCALE_ID}/#`);
  mq.subscribe([T.weight, T.status, T.info]);
});
mq.on('error', (err) => console.error('[後端] MQTT 錯誤：', err.message));

mq.on('message', (topic, payload) => {
  if (topic === T.weight) {
    let msg;
    try { msg = JSON.parse(payload.toString()); } catch { return; }
    if (typeof msg.grams !== 'number') return;
    if (msg.seq === state.seq) return; // 同一筆不重複處理
    const extra = { stable: typeof msg.stable === 'boolean' ? msg.stable : null, tare: Number.isFinite(msg.tare) ? msg.tare : null };
    Object.assign(state, { grams: msg.grams, seq: msg.seq, ms: msg.ms, ...extra, at: Date.now(), online: true });
    broadcast({ type: 'weight', grams: msg.grams, seq: msg.seq, ms: msg.ms, ...extra, at: state.at });
  } else if (topic === T.status) {
    state.online = payload.toString() === 'online';
    broadcastStatus();
  } else if (topic === T.info) {
    try { state.info = JSON.parse(payload.toString()); } catch { return; }
    broadcast({ type: 'info', ...state.info });
  }
});

// ---------- WebSocket ----------

const server = http.createServer(handleHttp);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(obj) {
  const text = JSON.stringify(obj);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(text);
}
const statusMsg = () => ({ type: 'status', online: state.online, stale: isStale() });
function broadcastStatus() { broadcast(statusMsg()); }

wss.on('connection', (ws) => {
  ws.send(JSON.stringify(statusMsg()));
  if (state.grams !== null) ws.send(JSON.stringify({ type: 'weight', grams: state.grams, seq: state.seq, ms: state.ms, stable: state.stable, tare: state.tare, at: state.at }));
  if (state.info) ws.send(JSON.stringify({ type: 'info', ...state.info }));

  // 前端 → 後端：{"type":"sim_pour"} 叫模擬秤加水 400 ms（硬體到之前測流程用，實機會忽略）
  ws.on('message', (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (msg.type === 'sim_pour') mq.publish(T.cmd, JSON.stringify({ cmd: 'pour', ms: 400 }));
  });
});

// 每秒檢查一次是否逾時，讓前端知道要暫停
let lastStale = null;
setInterval(() => {
  const s = isStale();
  if (s !== lastStale) { lastStale = s; broadcastStatus(); }
}, 1000);

// ---------- HTTP ----------

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); } });
  });
}

const findRecipe = (id) => data.recipes.find((r) => String(r.id) === String(id));

function validRecipe(r) {
  return r && typeof r.name === 'string' && Array.isArray(r.steps) && r.steps.length > 0 &&
    r.steps.every((s) => Number(s.grams) > 0 && Number(s.wait) >= 0);
}

async function handleHttp(req, res) {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE' });
    return res.end();
  }
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, { ...state, stale: isStale() });
    if (url.pathname === '/api/tare' && req.method === 'POST') {
      mq.publish(T.cmd, JSON.stringify({ cmd: 'tare' }), { qos: 1 });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/calibrate' && req.method === 'POST') {
      const { grams } = await readBody(req);
      if (!(Number(grams) > 0)) return send(res, 400, { error: '要輸入秤上物品的重量（克，大於 0）' });
      mq.publish(T.cmd, JSON.stringify({ cmd: 'calibrate', grams: Number(grams) }), { qos: 1 });
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/recipes' && req.method === 'GET') return send(res, 200, data.recipes);
    if (url.pathname === '/api/recipes' && req.method === 'POST') {
      const r = await readBody(req);
      if (!validRecipe(r)) return send(res, 400, { error: '配方需要名稱與至少一段；注水量 > 0，等待秒數 >= 0' });
      const recipe = { id: Date.now(), name: r.name, steps: r.steps.map((s) => ({ grams: Number(s.grams), wait: Number(s.wait) })) };
      data.recipes.push(recipe); save();
      return send(res, 201, recipe);
    }
    if (url.pathname === '/api/brews' && req.method === 'GET') {
      const items = [...data.brews].sort((a, b) => b.id - a.id).map(listItem);
      return send(res, 200, { stats: stats(data.brews), items });
    }
    if (url.pathname === '/api/brews' && req.method === 'POST') {
      const b = await readBody(req);
      // 存一份當時的配方，之後配方被改或刪掉，回饋還是對得上
      const recipe = findRecipe(b.recipeId);
      const brew = {
        id: Date.now(),
        at: new Date().toISOString(),
        recipeId: b.recipeId,
        recipeName: String(b.recipeName || recipe?.name || ''),
        totalGrams: Number(b.totalGrams) || 0,
        seconds: Number(b.seconds) || 0,
        curve: Array.isArray(b.curve) ? b.curve.slice(0, 5000) : [],
        recipe: recipe ? { ...recipe } : undefined,
        stopTolerance: b.stopTolerance >= 0 && b.stopTolerance <= 10 ? Number(b.stopTolerance) : undefined,
        ...cleanEntry(b),
      };
      if (recipe && Array.isArray(brew.curve)) brew.summary = summarizeBrew(recipe, brew.curve, brew.stopTolerance);
      data.brews.push(brew); save();
      return send(res, 201, brew);
    }
    const one = url.pathname.match(/^\/api\/brews\/(\d+)$/);
    if (one) {
      const i = data.brews.findIndex((x) => String(x.id) === one[1]);
      if (i < 0) return send(res, 404, { error: '找不到這筆沖煮紀錄' });
      if (req.method === 'GET') return send(res, 200, data.brews[i]);
      if (req.method === 'PATCH') {
        Object.assign(data.brews[i], cleanEntry(await readBody(req)));
        save();
        return send(res, 200, data.brews[i]);
      }
      if (req.method === 'DELETE') {
        data.brews.splice(i, 1); save();
        return send(res, 200, { ok: true });
      }
    }
    const fb = url.pathname.match(/^\/api\/brews\/(\d+)\/feedback$/);
    if (fb && req.method === 'POST') {
      const brew = data.brews.find((x) => String(x.id) === fb[1]);
      if (!brew) return send(res, 404, { error: '找不到這筆沖煮紀錄' });
      // 可以順便帶最新的口味、評分、心得過來，先存再問
      Object.assign(brew, cleanEntry(await readBody(req)));
      save();
      try {
        const recipe = brew.recipe || findRecipe(brew.recipeId);
        brew.feedback = await brewFeedback(recipe, brew, previousBrews(data.brews, brew));
        save();
        return send(res, 200, brew.feedback);
      } catch (e) {
        if (e instanceof FeedbackError) return send(res, e.status, { error: e.message });
        throw e;
      }
    }
    // 其他路徑：提供前端靜態檔（frontend/ 資料夾存在時）
    if (req.method === 'GET') return serveStatic(url.pathname, res);
    send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error('[後端]', e);
    send(res, e instanceof SyntaxError ? 400 : 500, { error: e.message });
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function serveStatic(p, res) {
  const file = path.join(PUBLIC_DIR, p === '/' ? 'index.html' : p);
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

server.listen(PORT, () => console.log(`[後端] http://localhost:${PORT}  WebSocket ws://localhost:${PORT}/ws`));
