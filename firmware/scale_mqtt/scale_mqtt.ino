// Arduino UNO WiFi Rev2 + HX711：把重量發到 MQTT（草稿，硬體到了再實測）
//
// 需要的函式庫（Arduino IDE > 程式庫管理員）：
//   WiFiNINA、ArduinoMqttClient、HX711 (by Bogdan Necula)
//
// 接線：HX711 DT -> D3、SCK -> D2、VCC -> 5V、GND -> GND
//
// 發送格式與 simulator/fake_scale.js 完全相同，後端不用改：
//   scale/14/weight  {"grams":123.4,"seq":42,"ms":123456}   每 200 ms
//   scale/14/status  online / offline（遺囑，retained）
//   scale/14/cmd     收 {"cmd":"tare"}

#include <WiFiNINA.h>
#include <ArduinoMqttClient.h>
#include <HX711.h>
#include "secrets.h"  // 複製 secrets.example.h 成 secrets.h 再填

const int PIN_DT = 3;
const int PIN_SCK = 2;
const unsigned long PUBLISH_MS = 200;

// 校正：放 500 g 砝碼，把讀數 / 500 填這裡（先用 1 讀原始值）
float CALIBRATION = 1.0;

String T_WEIGHT = String("scale/") + SCALE_ID + "/weight";
String T_STATUS = String("scale/") + SCALE_ID + "/status";
String T_CMD    = String("scale/") + SCALE_ID + "/cmd";

WiFiClient net;
MqttClient mqtt(net);
HX711 scale;
unsigned long seq = 0;
unsigned long lastPublish = 0;

void connectWiFi() {
  while (WiFi.status() != WL_CONNECTED) {
    Serial.print("連線 Wi-Fi ");
    Serial.println(WIFI_SSID);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    delay(3000);
  }
  Serial.print("IP: ");
  Serial.println(WiFi.localIP());
}

void connectMqtt() {
  mqtt.setId(String("scale-") + SCALE_ID);
  // 遺囑：秤斷電或斷網時，broker 代發 offline
  mqtt.beginWill(T_STATUS, true, 1);
  mqtt.print("offline");
  mqtt.endWill();

  while (!mqtt.connect(MQTT_HOST, MQTT_PORT)) {
    Serial.print("MQTT 連線失敗，錯誤碼 ");
    Serial.println(mqtt.connectError());
    delay(2000);
  }
  mqtt.beginMessage(T_STATUS, true, 1);
  mqtt.print("online");
  mqtt.endMessage();
  mqtt.subscribe(T_CMD);
  Serial.println("MQTT 已連線");
}

void onMessage(int size) {
  String payload;
  while (mqtt.available()) payload += (char)mqtt.read();
  if (payload.indexOf("\"tare\"") >= 0) {
    scale.tare();
    Serial.println("歸零");
  }
}

void setup() {
  Serial.begin(115200);
  scale.begin(PIN_DT, PIN_SCK);
  scale.set_scale(CALIBRATION);
  scale.tare();
  connectWiFi();
  mqtt.onMessage(onMessage);
  connectMqtt();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) connectWiFi();
  if (!mqtt.connected()) connectMqtt();
  mqtt.poll();

  if (millis() - lastPublish >= PUBLISH_MS && scale.is_ready()) {
    lastPublish = millis();
    float grams = scale.get_units(2);
    seq++;
    mqtt.beginMessage(T_WEIGHT);
    mqtt.print("{\"grams\":");
    mqtt.print(grams, 1);
    mqtt.print(",\"seq\":");
    mqtt.print(seq);
    mqtt.print(",\"ms\":");
    mqtt.print(millis());
    mqtt.print("}");
    mqtt.endMessage();
  }
}
