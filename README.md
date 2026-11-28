# Wi-Fi 手沖咖啡秤與自訂分段沖煮

國立臺灣海洋大學「物聯網技術與應用」期末專題，第 14 組（詹貴帆、蕭丞佑）。

手沖時要同時注意累積重量、等待時間和目前段落。這個專題用荷重元＋Arduino 做一台 Wi-Fi 秤，搭配 App Inventor 2 做的手機 App：在 App 裡設定每段注水克數與等待秒數，App 即時顯示重量、剩餘克數，達標時提醒停水並開始倒數。

## 架構

```
荷重元 → HX711 → Arduino UNO WiFi Rev2 ──Wi-Fi / HTTP──→ 手機 App（App Inventor 2）
                  換算克數、歸零               GET /weight     配方設定、沖煮流程、倒數提示
```

| 資料夾 | 內容 |
|---|---|
| `firmware/scale_server/` | Arduino 韌體：讀 HX711、移動平均去抖動、HTTP 重量 API |
| `app-inventor/` | App Inventor 2 App 的製作說明（之後放匯出的 `.aia`） |
| `tools/mock_server.py` | 模擬秤，硬體還沒到時用電腦假裝成 Arduino 測 App |

## 硬體

- Arduino UNO WiFi Rev2（課程借用）
- HX711＋5 kg 荷重元＋壓克力秤台套件
- 接線：HX711 `DT → D3`、`SCK → D2`、`VCC → 5V`、`GND → GND`

## API

| 路徑 | 回傳 |
|---|---|
| `GET /weight` | `{"grams": 123.4, "seq": 42, "ms": 123456}` |
| `GET /tare` | 歸零，`{"ok": true}` |

`seq` 每次讀到新重量就加 1，App 用它判斷資料有沒有更新；超過 2 秒沒更新就視為斷線並暫停沖煮。

## 開始使用

### 韌體

1. Arduino IDE 安裝程式庫 `WiFiNINA`、`HX711`（Bogdan Necula）。
2. 複製 `firmware/scale_server/secrets.example.h` 為 `secrets.h`，填入 Wi-Fi 名稱與密碼（`secrets.h` 不會進 git）。
3. 上傳後打開序列埠監控視窗（115200），會印出 Arduino 的 IP。
4. 校正：見 `scale_server.ino` 開頭的 `CALIBRATION_FACTOR` 說明。

### 沒有硬體時測 App

```bash
python3 tools/mock_server.py
```

App 的 IP 改成電腦的區網 IP、埠號 8080。用瀏覽器打開 `/pour/start`、`/pour/stop` 模擬注水，`/offline` 模擬斷線。

### App

見 [`app-inventor/README.md`](app-inventor/README.md)。
