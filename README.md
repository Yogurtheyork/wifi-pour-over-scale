# Wi-Fi 手沖咖啡秤與自訂分段沖煮

國立臺灣海洋大學「物聯網技術與應用」期末專題，第 14 組（詹貴帆、蕭丞佑）。

用荷重元＋Arduino 做一台 Wi-Fi 秤。網頁前端設定每段注水克數與等待秒數，沖煮時即時顯示重量、剩餘克數，達標時提醒停水並開始倒數。

## 架構

```
[秤] Arduino + HX711 ──MQTT──> [Broker] Mosquitto <──MQTT── [後端] Node.js ──WebSocket/REST──> [前端] 網頁
     （硬體到之前用 simulator/ 代替）                         配方、紀錄、歸零指令
```

秤只負責「量重量、發出去」。後端訂閱 MQTT，再用 WebSocket 推給前端。後端與前端都只認下面的資料契約，所以模擬秤換成實機時，後端和前端一行都不用改。

| 資料夾 | 內容 |
|---|---|
| `broker/`、`docker-compose.yml` | Mosquitto MQTT broker 設定 |
| `simulator/` | 模擬秤（Node.js），硬體到之前用電腦假裝成 Arduino |
| `backend/` | 後端：MQTT → WebSocket，配方與沖煮紀錄 API，順便提供 `frontend/` 靜態檔 |
| `firmware/scale_mqtt/` | Arduino UNO WiFi Rev2 韌體（草稿） |
| `frontend/` | 網頁前端（手機用）：選配方 → 開始 → 沖煮畫面。純 HTML/CSS/JS，由後端直接提供 |

## 資料契約（MQTT）

| Topic | 方向 | 內容 |
|---|---|---|
| `scale/14/weight` | 秤 → | `{"grams":123.4,"seq":42,"ms":123456}`，每 200 ms |
| `scale/14/status` | 秤 → | `online` / `offline`（retained，斷線時由 broker 代發遺囑） |
| `scale/14/cmd` | → 秤 | `{"cmd":"tare"}` 歸零；`{"cmd":"pour","ms":400}` 只有模擬秤會理，用來在網頁上長按模擬倒水 |

超過 2 秒沒有新的 `seq` 就視為資料中斷，前端應暫停沖煮流程。

## 後端 API

- WebSocket `ws://localhost:3000/ws`：`{"type":"weight",...}`、`{"type":"status","online":true,"stale":false}`
- `GET /api/state`、`POST /api/tare`
- `GET/POST /api/recipes`：`{"name":"三段","steps":[{"grams":40,"wait":30},...]}`
  - 預設配方在 `backend/recipes.json`：粕谷哲 4:6 法（20 g 粉、300 g 水、5 段各 60 g）與本組三段範例。`grams` 是該段注水量，`wait` 是「這一段開始注水後，隔幾秒開始下一段」（4:6 法每段 45 秒），時間從偵測到第一次注水起算。改了之後刪掉 `backend/data.json` 重開後端即可載入。
- `GET/POST /api/brews`：沖煮紀錄

## 前端（手機網頁）

後端開著時，瀏覽器開 `http://<跑後端那台的 IP>:3000`（例如 Tailscale IP）。

1. 選配方 → 看每段的時間與克數 → 按「開始」（會先歸零）。
2. 偵測到重量增加 2 g 以上就開始計時。
3. 每一段：大字顯示目前重量；這一段剩 15 g 時提醒「準備停」；達標顯示「停」；下一段開始前 3 秒倒數 3-2-1；時間到進下一段。
4. 最後一段達標就結束，存一筆沖煮紀錄。秤斷線或資料中斷時計時會暫停。

沖煮畫面下方的「長按模擬倒水」是硬體到之前測流程用的，按住時模擬秤會加水（模擬秤要開著）。

流程邏輯在 `frontend/brew-logic.js`，測試：`node --test frontend/test/*.mjs`。

## 在電腦上跑（不需要硬體）

需要 Node.js 18+ 與 Docker（或自行安裝 Mosquitto）。

```bash
docker compose up -d                 # 1. 啟動 broker（1883 MQTT、9001 WebSocket）
cd simulator && npm install && npm start   # 2. 模擬秤：按 p 注水、t 歸零、o 斷線
cd backend && npm install && npm start     # 3. 後端，http://localhost:3000
```

也可以用 [MQTTX](https://mqttx.app/) 連 `localhost:1883` 訂閱 `scale/14/#`，直接看到秤發出的訊息，或手動發 `{"cmd":"tare"}`。

## 換成實機

1. Arduino IDE 安裝 WiFiNINA、ArduinoMqttClient、HX711（Bogdan Necula）。
2. 接線：HX711 `DT → D3`、`SCK → D2`、`VCC → 5V`、`GND → GND`。
3. 複製 `firmware/scale_mqtt/secrets.example.h` 為 `secrets.h`，填 Wi-Fi 與跑 broker 那台電腦的區網 IP。
4. 先用 `CALIBRATION = 1` 讀原始值，放 500 g 砝碼後把「讀數 ÷ 500」填回去。
5. 燒錄，關掉 simulator。秤和電腦要在同一個網路（學校 Wi-Fi 若隔離裝置，改用手機熱點）。

## 硬體

- Arduino UNO WiFi Rev2（課程借用）
- HX711＋5 kg 荷重元＋壓克力秤台套件
