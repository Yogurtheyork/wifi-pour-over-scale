// ESP32 DevKit + HX711：把重量發到 MQTT
//
// 需要的函式庫（Arduino IDE > 程式庫管理員）：
//   ArduinoMqttClient（Arduino）、HX711（Bogdan Necula）
// 開發板：開發板管理員裝「esp32 by Espressif」，選 ESP32 Dev Module
//
// 接線（HX711 → ESP32）：VCC → 3V3、GND → GND、DT → GPIO16、SCK → GPIO4
// 荷重元 → HX711：紅 E+、黑 E-、白 A-、綠 A+
//
// 發送格式與 simulator/fake_scale.js 相同（見 README「資料契約」）：
//   scale/14/weight  {"grams":123.4,"seq":42,"ms":123456,"stable":true,"tare":3}  每筆新讀數（約 10 Hz）
//   scale/14/status  online / offline（遺囑，retained）
//   scale/14/info    {"fw":"esp32-1.0","factor":...,"ip":"...","rssi":-60}（retained）
//   scale/14/cmd     收 {"cmd":"tare"}、{"cmd":"calibrate","grams":100}
//
// 序列埠（115200）指令，沒有 Wi-Fi 也能用：
//   t          歸零
//   c 100      目前秤上的東西是 100 g，用它校正（先歸零再放）
//   r          印 2 秒原始值
//   i          印目前設定

#include <WiFi.h>
#include <Preferences.h>
#include <ArduinoMqttClient.h>
#include <HX711.h>
#include "scale_filter.h"
#include "secrets.h"  // 複製 secrets.example.h 成 secrets.h 再填

const char *FW = "esp32-1.0";
const int PIN_DT = 16;
const int PIN_SCK = 4;
const float DEFAULT_FACTOR = 420.0f;  // 未校正時的猜測值（每克多少原始讀數），一定要校正

String T_WEIGHT = String("scale/") + SCALE_ID + "/weight";
String T_STATUS = String("scale/") + SCALE_ID + "/status";
String T_INFO   = String("scale/") + SCALE_ID + "/info";
String T_CMD    = String("scale/") + SCALE_ID + "/cmd";

WiFiClient net;
MqttClient mqtt(net);
HX711 hx;
ScaleFilter filter;
Preferences prefs;

long offset = 0;      // 歸零時的原始讀數
float factor = DEFAULT_FACTOR;
bool calibrated = false;
unsigned long seq = 0;
unsigned long tareCount = 0;  // 每歸零一次 +1，前端用來確認歸零已完成
unsigned long lastWifiTry = 0, lastMqttTry = 0, lastInfo = 0;
bool wifiWasUp = false;

// ---------- 秤 ----------

long rawAverage(int times) {
  long long sum = 0;
  int got = 0;
  for (int i = 0; i < times; i++) {
    if (!hx.wait_ready_timeout(300)) continue;
    sum += hx.read();
    got++;
  }
  return got ? (long)(sum / got) : offset;
}

void doTare() {
  offset = rawAverage(8);  // 約 0.8 秒
  filter.reset();
  tareCount++;
  prefs.putLong("offset", offset);
  Serial.printf("歸零完成，offset = %ld\n", offset);
}

bool doCalibrate(float grams) {
  if (grams <= 0) return false;
  long raw = rawAverage(15);
  float f = (raw - offset) / grams;
  if (fabsf(f) < 1.0f) {
    Serial.println("校正失敗：讀數和歸零時幾乎一樣，東西有放上去嗎？");
    return false;
  }
  factor = f;
  calibrated = true;
  filter.reset();
  prefs.putFloat("factor", factor);
  Serial.printf("校正完成：factor = %.3f（%.1f g = %ld 原始讀數）\n", factor, grams, raw - offset);
  return true;
}

// ---------- 網路 ----------

void publishInfo() {
  if (!mqtt.connected()) return;
  mqtt.beginMessage(T_INFO, true, 1);
  mqtt.printf("{\"fw\":\"%s\",\"factor\":%.3f,\"calibrated\":%s,\"ip\":\"%s\",\"rssi\":%d}",
              FW, factor, calibrated ? "true" : "false", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  mqtt.endMessage();
  lastInfo = millis();
}

void onMessage(int size) {
  String p;
  while (mqtt.available()) p += (char)mqtt.read();
  if (p.indexOf("\"tare\"") >= 0) {
    doTare();
  } else if (p.indexOf("\"calibrate\"") >= 0) {
    int i = p.indexOf("\"grams\"");
    float g = i >= 0 ? p.substring(p.indexOf(':', i) + 1).toFloat() : 0;
    doCalibrate(g);
    publishInfo();
  }
}

// 不擋住主迴圈：沒網路時秤和序列埠照常運作
void keepConnected() {
  unsigned long now = millis();
  if (WiFi.status() != WL_CONNECTED) {
    if (wifiWasUp) { Serial.println("Wi-Fi 斷線"); wifiWasUp = false; }
    if (now - lastWifiTry > 10000 || lastWifiTry == 0) {
      lastWifiTry = now;
      Serial.printf("連線 Wi-Fi %s ...\n", WIFI_SSID);
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
    return;
  }
  if (!wifiWasUp) {
    wifiWasUp = true;
    Serial.print("Wi-Fi 已連線，IP: ");
    Serial.println(WiFi.localIP());
  }
  if (mqtt.connected()) return;
  if (now - lastMqttTry < 3000 && lastMqttTry != 0) return;
  lastMqttTry = now;

  mqtt.setId(String("scale-") + SCALE_ID);
  mqtt.setConnectionTimeout(2000);
  mqtt.beginWill(T_STATUS, true, 1);  // 斷電、斷網時 broker 代發 offline
  mqtt.print("offline");
  mqtt.endWill();
  if (!mqtt.connect(MQTT_HOST, MQTT_PORT)) {
    Serial.printf("MQTT 連不上 %s:%d（錯誤碼 %d）\n", MQTT_HOST, MQTT_PORT, mqtt.connectError());
    return;
  }
  mqtt.beginMessage(T_STATUS, true, 1);
  mqtt.print("online");
  mqtt.endMessage();
  mqtt.subscribe(T_CMD);
  publishInfo();
  Serial.println("MQTT 已連線");
}

// ---------- 序列埠 ----------

void handleSerial() {
  if (!Serial.available()) return;
  String line = Serial.readStringUntil('\n');
  line.trim();
  if (line == "t") doTare();
  else if (line.startsWith("c")) { doCalibrate(line.substring(1).toFloat()); publishInfo(); }
  else if (line == "r") {
    for (int i = 0; i < 20; i++) {
      if (!hx.wait_ready_timeout(300)) continue;
      long r = hx.read();
      Serial.printf("raw %ld  (扣歸零 %ld)\n", r, r - offset);
    }
  } else if (line == "i") {
    Serial.printf("fw %s  offset %ld  factor %.3f%s  Wi-Fi %s  MQTT %s\n", FW, offset, factor,
                  calibrated ? "" : "（未校正）", WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "未連線",
                  mqtt.connected() ? "已連線" : "未連線");
  } else if (line.length()) {
    Serial.println("指令：t 歸零、c <克數> 校正、r 原始值、i 設定");
  }
}

// ---------- 主程式 ----------

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\n手沖咖啡秤 %s\n", FW);

  prefs.begin("scale", false);
  calibrated = prefs.isKey("factor");
  factor = prefs.getFloat("factor", DEFAULT_FACTOR);

  hx.begin(PIN_DT, PIN_SCK);  // gain 128，A 通道
  if (!hx.wait_ready_timeout(2000)) Serial.println("讀不到 HX711：檢查 DT→GPIO16、SCK→GPIO4、VCC→3V3、GND");
  doTare();  // 開機自動歸零：開機時秤上不要放東西
  if (!calibrated) Serial.println("還沒校正：先 t 歸零，放已知重量的東西，再輸入 c <克數>");

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // 關省電，延遲比較穩定
  mqtt.onMessage(onMessage);
  Serial.println("指令：t 歸零、c <克數> 校正、r 原始值、i 設定");
}

void loop() {
  handleSerial();
  keepConnected();
  if (mqtt.connected()) mqtt.poll();
  if (mqtt.connected() && millis() - lastInfo > 30000) publishInfo();  // 順便讓網頁看到訊號強度

  if (!hx.is_ready()) return;  // HX711 約每 100 ms 有一筆新資料
  long raw = hx.read();
  float grams = filter.update((raw - offset) / factor);
  seq++;

  if (mqtt.connected()) {
    mqtt.beginMessage(T_WEIGHT);
    mqtt.printf("{\"grams\":%.1f,\"seq\":%lu,\"ms\":%lu,\"stable\":%s,\"tare\":%lu}",
                grams, seq, millis(), filter.isStable() ? "true" : "false", tareCount);
    mqtt.endMessage();
  }
  static unsigned long lastPrint = 0;
  if (millis() - lastPrint > 500) {  // 序列埠每 0.5 秒印一次，方便沒網路時看
    lastPrint = millis();
    Serial.printf("%.1f g%s\n", grams, filter.isStable() ? "" : " ~");
  }
}
