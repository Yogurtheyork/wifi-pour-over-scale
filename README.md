# Wi-Fi 手沖咖啡秤

用 ESP32＋荷重元自製的 Wi-Fi 咖啡秤，搭配手機網頁帶你一段一段沖。

<p align="center">
  <img src="enclosure/preview/assembly.png" alt="咖啡秤外殼組裝圖" width="48%">
  <img src="enclosure/preview/exploded.png" alt="咖啡秤外殼分解圖" width="48%">
</p>

- **分段沖煮**：自訂每段的注水克數與等待秒數，即時顯示重量，快到目標時提醒停水並倒數下一段。
- **沖煮日記**：每一杯自動記下重量曲線、每段表現、豆子與研磨，可以補評分與心得。
- **AI 建議**：請 Claude 比對這杯和同配方的前幾杯，給下次的調整方向。
- **不用硬體也能跑**：內附模擬秤，在電腦上就能試完整流程。
- **3D 列印外殼**：OpenSCAD 參數化模型，附可直接列印的 STL。

目錄：[架構](#架構)｜[在電腦上跑](#在電腦上跑不需要硬體)｜[硬體與外殼](#硬體與外殼)｜[換成實機](#換成實機esp32)｜[手機網頁](#前端手機網頁)｜[資料契約](#資料契約mqtt)｜[後端 API](#後端-api)

## 架構

```
[秤] ESP32 + HX711 ──MQTT──> [Broker] Mosquitto <──MQTT── [後端] Node.js ──WebSocket/REST──> [前端] 網頁
     （沒有硬體時用 simulator/ 代替）                        配方、紀錄、歸零／校正指令

[後端] ──HTTPS──> Claude API：沖完一杯後依注水數據與口味感受給建議
```

秤只負責「量重量、發出去」。後端訂閱 MQTT，再用 WebSocket 推給前端。後端與前端都只認下面的資料契約，所以模擬秤換成實機時，後端和前端一行都不用改。

| 資料夾 | 內容 |
|---|---|
| `broker/`、`docker-compose.yml` | Mosquitto MQTT broker 設定 |
| `simulator/` | 模擬秤（Node.js），沒有硬體時用電腦假裝成秤 |
| `backend/` | 後端：MQTT → WebSocket，配方與沖煮紀錄 API、AI 沖煮回饋，順便提供 `frontend/` 靜態檔 |
| `firmware/scale_esp32/` | ESP32 韌體：10 Hz 讀 HX711、濾波、零點追蹤、校正存在 ESP32 裡，發到 MQTT |
| `firmware/hx711_test/` | HX711 接線測試（不用 Wi-Fi），第一次接好先燒這個 |
| `enclosure/` | 3D 列印外殼：OpenSCAD 原始檔、STL、預覽圖 |
| `frontend/` | 網頁前端（手機用）：選配方 → 開始 → 沖煮畫面。純 HTML/CSS/JS，由後端直接提供 |

## 在電腦上跑（不需要硬體）

需要 Node.js 18+ 與 Docker（或自行安裝 Mosquitto）。

```bash
docker compose up -d                 # 1. 啟動 broker（1883 MQTT、9001 WebSocket）
cd simulator && npm install && npm start   # 2. 模擬秤：按 p 注水、t 歸零、o 斷線
cd backend && npm install && npm start     # 3. 後端，http://localhost:3000
```

也可以用 [MQTTX](https://mqttx.app/) 連 `localhost:1883` 訂閱 `scale/14/#`，直接看到秤發出的訊息，或手動發 `{"cmd":"tare"}`。

## 硬體與外殼

| 零件 | 說明 |
|---|---|
| ESP32 DevKit V1 | CH340、Type-C |
| HX711 模組＋2 kg 荷重元 | 0.1 g 顯示解析度，荷重元 80 mm 長、11 mm 厚 |
| M4×25 ×6、M5×25 ×2 | 丸頭機械螺絲，鎖進印出來的螺紋，不用螺帽 |
| Ø12 橡膠腳墊 ×4 | 貼在底部 |
| 3D 列印外殼 | 約 200×150×50 mm，PLA 約 213 g |

外殼分三層：上板（秤盤）、X 型固定板、下板。上板只碰荷重元，不碰下板，所以重量全部經過荷重元。

| 內部 | 剖面 |
|---|---|
| ![拿掉上板的內部](enclosure/preview/inside.png) | ![剖面圖](enclosure/preview/section.png) |

組裝步驟：

![四步驟組裝圖](enclosure/preview/assembly_steps.png)

列印檔、螺絲清單與修改方式見 [enclosure/README.md](enclosure/README.md)。

## 換成實機（ESP32）

### 1. 裝 Arduino IDE 的東西

- 開發板管理員：「esp32 by Espressif Systems」，開發板選 **ESP32 Dev Module**
- 程式庫管理員：**HX711**（Bogdan Necula）、**ArduinoMqttClient**（Arduino）
- ESP32 DevKit 是 CH340 USB 晶片，Windows 若沒有 COM 埠，要裝 CH340 驅動。WSL 看不到 USB，燒錄請用 Windows 的 Arduino IDE。

### 2. 接線

| HX711 | ESP32 |
|---|---|
| VCC | 3V3 |
| GND | GND |
| DT | GPIO16 |
| SCK | GPIO4 |

荷重元 → HX711：紅 E+、黑 E-、白 A-、綠 A+。

### 3. 先燒接線測試 `firmware/hx711_test/`

序列埠監控視窗 115200。有一直印數字、壓秤台數字會變、取樣約 10 筆/秒，就是接好了。

### 4. 燒正式韌體 `firmware/scale_esp32/`

1. 複製 `secrets.example.h` 成 `secrets.h`，填 Wi-Fi（ESP32 只支援 2.4 GHz）與跑 broker 那台電腦的區網 IP。
2. 開機時秤上不要放東西（會自動歸零）。
3. 校正（只要做一次，係數存在 ESP32 裡，重燒韌體也不會掉）：
   - 網頁 ⚙ 秤設定：歸零 → 放用家裡咖啡秤量過的東西 → 輸入克數 → 校正；或
   - 序列埠：`t` 歸零 → 放東西 → `c 250.0`（`r` 看原始值、`i` 看設定）
4. 關掉 simulator。

韌體做的事：HX711 每 100 ms 一筆 → 中位數去尖峰 → 自適應平滑（靜止時數字不跳、注水時不延遲）→ 穩定且在 ±0.3 g 內時慢慢追零點（抵銷溫度漂移）→ 0.1 g 顯示。沒有 Wi-Fi 時秤照常運作，每 10 秒重試。

### 5. 網路：ESP32 要連得到 broker

ESP32 連的是「跑 Mosquitto 那台電腦的區網 IP」的 1883 埠：

- 公共或校園 Wi-Fi 常會隔離裝置，連不上就改用手機熱點（電腦和 ESP32 都連熱點）。
- broker 跑在 **WSL 的 Docker** 時，Windows 預設不會把 1883 開給區網。兩個方法擇一：
  - WSL 開 mirrored 網路：`%UserProfile%\.wslconfig` 加上 `[wsl2]` 和 `networkingMode=mirrored` 兩行，`wsl --shutdown` 後重開；或
  - 用系統管理員 PowerShell 轉埠：`netsh interface portproxy add v4tov4 listenport=1883 connectport=1883 connectaddress=<WSL 的 IP>`
  - 另外 Windows 防火牆要允許 1883 輸入。
- 用 MQTTX 連 `<電腦區網 IP>:1883` 能看到 `scale/14/weight`，就代表通了。

## 前端（手機網頁）

後端開著時，瀏覽器開 `http://<跑後端那台的 IP>:3000`（例如 Tailscale IP）。

1. 選配方 → 看每段的時間與克數 → 填這杯的豆子、粉量、研磨、水溫（選填，會記住上次的）→ 按「開始」（會先歸零）。
2. 偵測到重量增加 2 g 以上就開始計時。
3. 每一段：大字顯示目前重量；這一段剩 15 g 時提醒「準備停」；離目標 5 g 以內（或超過，範圍可在 ⚙ 設定改）顯示「停」；下一段開始前 3 秒倒數 3-2-1；時間到進下一段。
4. 最後一段達標就結束，自動記進沖煮日記。秤斷線或資料中斷時計時會暫停。
5. 完成畫面按「寫日記・請 AI 給建議」：看重量曲線（實際 vs 配方目標，可以滑過去看每個時間點）和每段表格，打星星、選口味、寫心得，再請 AI 給建議。

首頁最上面的「沖煮日記」列出每一杯（日期、配方、豆子、評分、口味），上面是總杯數、最近 7 天杯數、平均評分。

右上角 ⚙ 是「秤設定」：看即時重量與是否穩定、韌體版本、校正狀態、Wi-Fi 訊號，可以歸零和校正。

沖煮畫面下方的「長按模擬倒水」是沒有硬體時測流程用的，按住時模擬秤會加水（模擬秤要開著）。接實機時會自動藏起來。

測試（不需要硬體）：

```bash
node --test frontend/test/*.mjs backend/test/*.test.js
g++ -std=c++11 -I firmware/scale_esp32 firmware/test/filter_test.cpp -o filter_test && ./filter_test   # 韌體濾波
```

## 資料契約（MQTT）

| Topic | 方向 | 內容 |
|---|---|---|
| `scale/14/weight` | 秤 → | `{"grams":123.4,"seq":42,"ms":123456,"stable":true,"tare":3}`，實機每筆新讀數（約 100 ms），模擬秤每 200 ms。`stable`：最近 1 秒沒在變；`tare`：歸零次數，每歸零一次 +1 |
| `scale/14/status` | 秤 → | `online` / `offline`（retained，斷線時由 broker 代發遺囑） |
| `scale/14/info` | 秤 → | `{"fw":"esp32-1.0","factor":456.1,"calibrated":true,"ip":"192.168.1.30","rssi":-58}`（retained，連線時和每 30 秒發一次） |
| `scale/14/cmd` | → 秤 | `{"cmd":"tare"}` 歸零；`{"cmd":"calibrate","grams":250}` 用秤上 250 g 的東西校正；`{"cmd":"pour","ms":400}` 只有模擬秤會理，用來在網頁上長按模擬倒水 |

前端按「開始」會送歸零，等看到 `tare` 數字變了才記基準，所以實機歸零要花 0.8 秒也不會算錯。

超過 2 秒沒有新的 `seq` 就視為資料中斷，前端應暫停沖煮流程。

## 後端 API

- WebSocket `ws://localhost:3000/ws`：`{"type":"weight",...}`、`{"type":"status","online":true,"stale":false}`、`{"type":"info",...}`
- `GET /api/state`、`POST /api/tare`、`POST /api/calibrate`（`{"grams":250}`）
- `GET/POST /api/recipes`：`{"name":"三段","steps":[{"grams":40,"wait":30},...]}`
  - 預設配方在 `backend/recipes.json`：粕谷哲 4:6 法（20 g 粉、300 g 水、5 段各 60 g）與三段範例。`grams` 是該段注水量，`wait` 是「這一段開始注水後，隔幾秒開始下一段」（4:6 法每段 45 秒），時間從偵測到第一次注水起算。改了之後刪掉 `backend/data.json` 重開後端即可載入。
- 沖煮日記（`backend/journal.js`，資料存在 `backend/data.json`）：
  - `GET /api/brews`：清單（新到舊，只有摘要）＋統計（總杯數、最近 7 天、平均評分）
  - `POST /api/brews`：沖完自動存一筆，含每 0.5 秒一筆的重量曲線 `curve`、每段整理 `summary`（`backend/brew-summary.js`）、豆子／粉量／研磨／水溫
  - `GET /api/brews/:id`：單筆完整內容；`PATCH /api/brews/:id`：補寫評分（1–5）、口味、心得、設定；`DELETE /api/brews/:id`
  - `POST /api/brews/:id/feedback`：把這杯的配方、每段達標時間／流速／超倒克數、設定、口味與評分，連同**同配方前 3 杯**交給 Claude，回一段 150 字內的建議並存進這筆

### AI 沖煮回饋（Claude API）

1. 到 Claude Console 申請 API 金鑰（或在跑後端的電腦上 `ant auth login`，就不用金鑰）。
2. 複製 `backend/.env.example` 成 `backend/.env`，填 `ANTHROPIC_API_KEY=...`（`.env` 不會進 git）。
3. 重開後端。在日記的單筆頁按「請 AI 給建議」。

預設模型 `claude-opus-5-5`（可在 `.env` 用 `CLAUDE_MODEL` 換），一次回饋大約幾千 token。沒設金鑰時按鈕會顯示要怎麼設定，其他功能照常。
