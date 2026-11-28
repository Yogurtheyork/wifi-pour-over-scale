// Wi-Fi 手沖咖啡秤：Arduino UNO WiFi Rev2 韌體
// 荷重元 → HX711 → Arduino，透過 Wi-Fi 提供 HTTP 重量 API 給 App Inventor 2 手機 App。
//
// 需要的函式庫（Arduino IDE → 程式庫管理員）：
//   - WiFiNINA
//   - HX711 (by Bogdan Necula)
//
// API（皆回傳 JSON，並附 CORS 標頭，瀏覽器也能直接讀取）：
//   GET /weight  → {"grams": 123.4, "seq": 42, "ms": 123456}
//   GET /tare    → 歸零，回傳 {"ok": true}

#include <SPI.h>
#include <WiFiNINA.h>
#include "HX711.h"
#include "secrets.h"  // 複製 secrets.example.h 為 secrets.h 並填入 Wi-Fi 帳密

// ---- 接線 ----
const int HX711_DOUT = 3;
const int HX711_SCK = 2;

// ---- 校正 ----
// 用已知重量（例如 500 g 砝碼）校正：
//   1. 先設為 1.0，上傳後歸零，放上砝碼，看序列埠的 raw 讀值
//   2. CALIBRATION_FACTOR = raw / 砝碼克數
float CALIBRATION_FACTOR = 1.0;

// ---- 去抖動：移動平均 ----
const int AVG_WINDOW = 5;
float samples[AVG_WINDOW];
int sampleIndex = 0;
bool samplesFilled = false;

HX711 scale;
WiFiServer server(80);
float currentGrams = 0;
unsigned long seq = 0;

void connectWiFi() {
  if (WiFi.status() == WL_NO_MODULE) {
    Serial.println("找不到 Wi-Fi 模組");
    while (true) {}
  }
  while (WiFi.status() != WL_CONNECTED) {
    Serial.print("連線到 ");
    Serial.println(WIFI_SSID);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    delay(5000);
  }
  Serial.print("已連線，IP：");
  Serial.println(WiFi.localIP());
}

void setup() {
  Serial.begin(115200);
  scale.begin(HX711_DOUT, HX711_SCK);
  scale.set_scale(CALIBRATION_FACTOR);
  scale.tare();
  connectWiFi();
  server.begin();
}

void readWeight() {
  if (!scale.is_ready()) return;
  samples[sampleIndex] = scale.get_units(1);
  sampleIndex = (sampleIndex + 1) % AVG_WINDOW;
  if (sampleIndex == 0) samplesFilled = true;

  int n = samplesFilled ? AVG_WINDOW : sampleIndex;
  float sum = 0;
  for (int i = 0; i < n; i++) sum += samples[i];
  currentGrams = n > 0 ? sum / n : 0;
  seq++;
}

void sendJson(WiFiClient &client, const String &body) {
  client.println("HTTP/1.1 200 OK");
  client.println("Content-Type: application/json");
  client.println("Access-Control-Allow-Origin: *");
  client.println("Cache-Control: no-store");
  client.println("Connection: close");
  client.println();
  client.println(body);
}

void handleClient() {
  WiFiClient client = server.available();
  if (!client) return;

  String requestLine = client.readStringUntil('\n');
  // 讀掉其餘標頭
  while (client.connected() && client.available()) {
    String line = client.readStringUntil('\n');
    if (line == "\r" || line.length() == 0) break;
  }

  if (requestLine.startsWith("GET /tare")) {
    scale.tare();
    sampleIndex = 0;
    samplesFilled = false;
    currentGrams = 0;
    sendJson(client, "{\"ok\":true}");
  } else if (requestLine.startsWith("GET /weight")) {
    String body = "{\"grams\":" + String(currentGrams, 1) +
                  ",\"seq\":" + String(seq) +
                  ",\"ms\":" + String(millis()) + "}";
    sendJson(client, body);
  } else {
    client.println("HTTP/1.1 404 Not Found");
    client.println("Access-Control-Allow-Origin: *");
    client.println("Connection: close");
    client.println();
  }
  delay(1);
  client.stop();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  readWeight();
  handleClient();
}
