// HX711 接線測試（ESP32）：只讀荷重元，不用 Wi-Fi。燒進去後開序列埠監控視窗，115200。
//
// 接線：HX711 VCC → 3V3、GND → GND、DT → GPIO16、SCK → GPIO4
//
// 看什麼：
//   1. 有一直印數字 → 接線 OK；一直印「讀不到 HX711」→ 檢查 DT/SCK/電源
//   2. 輕壓秤台，「扣歸零」要明顯變大（或變小）；放開回到 0 附近
//      壓了是負的也沒關係，校正係數會是負數；想要正的就把白、綠線對調
//   3. 不動時「扣歸零」跳動範圍 = 雜訊，越小越好（之後韌體會再濾波）
//
// 輸入 t 重新歸零。

#include <HX711.h>

const int PIN_DT = 16;
const int PIN_SCK = 4;
HX711 hx;
long offset = 0;

void setup() {
  Serial.begin(115200);
  delay(200);
  hx.begin(PIN_DT, PIN_SCK);
  Serial.println("\nHX711 測試，等 HX711 ...");
  while (!hx.wait_ready_timeout(1000)) Serial.println("讀不到 HX711：檢查 DT→GPIO16、SCK→GPIO4、VCC→3V3、GND");
  offset = hx.read_average(10);
  Serial.printf("歸零 offset = %ld，輸入 t 重新歸零\n", offset);
}

void loop() {
  if (Serial.available()) {
    if (Serial.read() == 't') { offset = hx.read_average(10); Serial.printf("歸零 offset = %ld\n", offset); }
  }
  if (!hx.wait_ready_timeout(1000)) { Serial.println("讀不到 HX711"); return; }
  static unsigned long last = 0, n = 0;
  long raw = hx.read();
  n++;
  if (millis() - last >= 1000) {  // 每秒印一次，順便看取樣率（一般 10 Hz）
    Serial.printf("原始 %ld  扣歸零 %ld  取樣 %lu 筆/秒\n", raw, raw - offset, n);
    last = millis();
    n = 0;
  }
}
