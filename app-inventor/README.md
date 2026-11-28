# App Inventor 2 手機 App 製作說明

在 [MIT App Inventor](https://ai2.appinventor.mit.edu/) 新建專案 `PourOverScale`。完成後用「專案 → 匯出所選專案 (.aia)」把檔案放進這個資料夾一起 commit。

## 畫面與元件

分成兩個 Screen，或在 `Screen1` 用兩個 VerticalArrangement 切換（下面以後者說明，資料共用比較簡單）。

### 連線區（最上方，一直顯示）

| 元件 | 名稱 | 用途 |
|---|---|---|
| TextBox | `txtHost` | Arduino IP:埠，例如 `192.168.1.50` 或模擬伺服器的 `192.168.1.20:8080` |
| Label | `lblConn` | 顯示「已連線／資料中斷」 |
| Button | `btnTare` | 歸零 |
| Label | `lblWeightSmall` | 目前重量 |

### 配方頁 `arrRecipe`

| 元件 | 名稱 | 用途 |
|---|---|---|
| TextBox（數字） | `txtGrams` | 新段落注水克數 |
| TextBox（數字） | `txtWait` | 新段落等待秒數 |
| Button | `btnAdd` | 新增段落 |
| ListView | `lstSteps` | 顯示段落，點一下刪除 |
| Button | `btnPreset` | 載入範例 40 g／30 秒、80 g／20 秒、80 g |
| Label | `lblError` | 配方錯誤訊息 |
| Button | `btnStart` | 開始沖煮（配方無效時 `Enabled = false`） |

### 沖煮頁 `arrBrew`

| 元件 | 名稱 | 用途 |
|---|---|---|
| Label | `lblStep` | 第 N 段 / 共 M 段 |
| Label | `lblInstruction` | 注水到 X g／停水等待／沖煮完成／資料中斷 |
| Label（大字） | `lblWeight` | 即時重量 |
| Label | `lblTarget`、`lblRemaining`、`lblCountdown` | 累積目標、還差幾克、倒數秒數 |
| Label | `lblOver` | 超量提示 |
| Button | `btnStop` | 結束並回到配方 |

### 不可見元件

| 元件 | 名稱 | 設定 |
|---|---|---|
| Web | `webWeight` | 讀重量 |
| Web | `webTare` | 歸零 |
| Clock | `clkPoll` | `TimerInterval = 250`，一直開著 |
| Clock | `clkCountdown` | `TimerInterval = 1000`，等待時才開 |
| Notifier | `notifier` | 超量與重新連線時的確認對話框 |
| Sound 或 Player | `beep` | （選配）達標時提示音，也可改用 Arduino 借來的蜂鳴器 |

## 全域變數

```
steps        ← 清單，每項是 [克數, 等待秒數]
targets      ← 累積目標清單，例如 [40, 120, 200]
state        ← "idle" | "pouring" | "waiting" | "confirm" | "paused" | "done"
stepIndex    ← 目前段落（從 1 開始，App Inventor 清單是 1-based）
weight       ← 最新重量
lastSeq      ← 上一次的 seq
lastFreshMs  ← 上一次 seq 改變的時間（Clock.SystemTime）
secondsLeft  ← 倒數剩餘秒數
prevState    ← 斷線前的狀態
```

## 主要積木邏輯

### 1. 讀重量（`clkPoll.Timer`）

```
設定 webWeight.Url = "http://" + txtHost.Text + "/weight"
呼叫 webWeight.Get

若 (Clock.SystemTime − lastFreshMs) > 2000：
    lblConn.Text = "資料中斷"
    若 state 是 pouring 或 waiting：
        prevState ← state；state ← "paused"
        clkCountdown.TimerEnabled ← false
        lblInstruction.Text = "重量資料中斷，已暫停"
```

### 2. 收到重量（`webWeight.GotText`）

```
json ← Web.JsonTextDecode(responseContent)
weight ← 在 json 中查找 "grams"
seq ← 在 json 中查找 "seq"
若 seq ≠ lastSeq：lastSeq ← seq；lastFreshMs ← Clock.SystemTime；lblConn.Text = "已連線"

若 state = "paused"：
    呼叫 notifier.ShowChooseDialog("已重新連線，目前 " + weight + " g，要繼續嗎？", "繼續", "重來")
    state ← "confirm-reconnect"

若 state = "pouring" 且 weight ≥ 選擇清單項目(targets, stepIndex)：
    呼叫 reachTarget         ← 同一段只會觸發一次，因為 state 會立刻改變

更新畫面：lblWeight、lblRemaining = max(0, 目標 − weight)
若 weight − 目標 ≥ 1：lblOver.Text = "超量 " + (weight − 目標) + " g，下一段沿用原本的累積目標"
```

### 3. 達標（程序 `reachTarget`）

```
若 stepIndex = 清單長度(targets)：
    state ← "done"；lblInstruction.Text = "沖煮完成"
否則：
    state ← "waiting"
    secondsLeft ← 選擇清單項目(選擇清單項目(steps, stepIndex), 2)
    clkCountdown.TimerEnabled ← true
    lblInstruction.Text = "停水，等待中"
    （選配）播放提示音
```

### 4. 倒數（`clkCountdown.Timer`）

```
secondsLeft ← secondsLeft − 1；lblCountdown.Text = secondsLeft
若 secondsLeft ≤ 0：
    clkCountdown.TimerEnabled ← false
    stepIndex ← stepIndex + 1
    若 weight ≥ 選擇清單項目(targets, stepIndex)：
        state ← "confirm"
        notifier.ShowChooseDialog("已超過第 " + stepIndex + " 段目標，直接視為完成嗎？", "是", "否")
    否則：
        state ← "pouring"；lblInstruction.Text = "注水到 " + 目標 + " g"
```

### 5. 對話框回覆（`notifier.AfterChoosing`）

```
若 state = "confirm"：      選「是」→ reachTarget；選「否」→ state ← "pouring"
若 state = "confirm-reconnect"：選「繼續」→ state ← prevState，若是 waiting 就重開 clkCountdown
                              選「重來」→ 回到配方頁
```

### 6. 配方驗證（程序 `validateRecipe`，每次新增或刪除段落後呼叫）

```
ok ← 清單長度(steps) > 0
對每個段落：克數 > 0，等待秒數 ≥ 0（最後一段不檢查等待）
btnStart.Enabled ← ok
lblError.Visible ← not ok
```

### 7. 開始沖煮（`btnStart.Click`）

```
targets ← 逐段累加 steps 的克數
stepIndex ← 1；state ← "pouring"
arrRecipe.Visible ← false；arrBrew.Visible ← true
```

## 測試流程

1. 先跑 `python3 tools/mock_server.py`，`txtHost` 填電腦 IP 加 `:8080`。
2. 載入範例配方，按開始，用瀏覽器開 `/pour/start`、`/pour/stop` 模擬注水，看 40 g 時是否提示停水並倒數 30 秒。
3. 打開 `/offline`，確認 App 2 秒後顯示資料中斷並暫停，10 秒後跳出「要繼續嗎？」。
4. 硬體到位後，`txtHost` 改成 Arduino 的 IP（埠 80 可省略）。
