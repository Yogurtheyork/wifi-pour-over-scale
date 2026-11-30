// 模擬秤：硬體到之前，用電腦假裝成 Arduino。
// 發送的 topic 和 JSON 格式和實機韌體完全相同（見 README「資料契約」）。
//
// 用法：
//   cd simulator && npm install && npm start
//   MQTT_URL=mqtt://192.168.1.20:1883 SCALE_ID=14 npm start
//
// 鍵盤操作：
//   p  開始／停止注水（約 15 g/秒）
//   t  歸零（等同後端送來 tare 指令）
//   o  模擬斷線 5 秒（停止發送，broker 會發出 offline）
//   q  離開

const mqtt = require('mqtt');

const MQTT_URL = process.env.MQTT_URL || 'mqtt://localhost:1883';
const SCALE_ID = process.env.SCALE_ID || '14';
const T = {
  weight: `scale/${SCALE_ID}/weight`,
  status: `scale/${SCALE_ID}/status`,
  cmd: `scale/${SCALE_ID}/cmd`,
};
const PUBLISH_MS = 200;
const POUR_GRAMS_PER_SEC = 15;

let grams = 0;
let pouring = false;
let seq = 0;
let offlineUntil = 0;
let pourUntil = 0;
const start = Date.now();

function connect() {
  const client = mqtt.connect(MQTT_URL, {
    clientId: `fake-scale-${SCALE_ID}-${Math.random().toString(16).slice(2, 8)}`,
    will: { topic: T.status, payload: 'offline', retain: true, qos: 1 },
    reconnectPeriod: 1000,
  });

  client.on('connect', () => {
    console.log(`[模擬秤] 已連線 ${MQTT_URL}，發送到 ${T.weight}`);
    client.publish(T.status, 'online', { retain: true, qos: 1 });
    client.subscribe(T.cmd);
  });

  client.on('message', (topic, payload) => {
    if (topic !== T.cmd) return;
    try {
      const msg = JSON.parse(payload.toString());
      if (msg.cmd === 'tare') {
        grams = 0;
        console.log('[模擬秤] 收到歸零指令');
      }
      // 網頁上「長按模擬倒水」：每次指令只倒一小段時間，沒有持續收到就自己停
      if (msg.cmd === 'pour') pourUntil = Date.now() + Math.min(Number(msg.ms) || 400, 2000);
    } catch {
      console.warn('[模擬秤] 指令格式錯誤：', payload.toString());
    }
  });

  return client;
}

let client = connect();

setInterval(() => {
  if (pouring || Date.now() < pourUntil) grams += (POUR_GRAMS_PER_SEC * PUBLISH_MS) / 1000 * (0.7 + Math.random() * 0.6);

  if (Date.now() < offlineUntil) return;
  if (!client.connected) return;

  const noise = (Math.random() - 0.5) * 0.4;
  seq += 1;
  client.publish(T.weight, JSON.stringify({
    grams: Math.round(Math.max(0, grams + noise) * 10) / 10,
    seq,
    ms: Date.now() - start,
  }));
}, PUBLISH_MS);

function simulateOffline() {
  console.log('[模擬秤] 模擬斷線 5 秒');
  offlineUntil = Date.now() + 5000;
  // 直接切斷連線（不送 DISCONNECT），broker 會發出遺囑 offline
  client.options.reconnectPeriod = 0;
  client.stream.destroy();
  client.end(true);
  setTimeout(() => { client = connect(); }, 5000);
}

if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (key) => {
    if (key === 'p') { pouring = !pouring; console.log(pouring ? '[模擬秤] 開始注水' : '[模擬秤] 停止注水'); }
    if (key === 't') { grams = 0; console.log('[模擬秤] 歸零'); }
    if (key === 'o') simulateOffline();
    if (key === 'q' || key === '\u0003') process.exit(0);
  });
  console.log('按 p 注水／停止、t 歸零、o 模擬斷線、q 離開');
}

setInterval(() => {
  if (process.stdin.isTTY) process.stdout.write(`\r目前重量 ${grams.toFixed(1)} g ${pouring ? '（注水中）' : '          '}`);
}, 500);
