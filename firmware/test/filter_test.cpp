// 濾波器在電腦上的測試（不需要硬體）
//   g++ -std=c++11 -I firmware/scale_esp32 firmware/test/filter_test.cpp -o /tmp/filter_test && /tmp/filter_test
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <random>
#include "scale_filter.h"

static int failed = 0;
#define CHECK(cond, ...) do { if (!(cond)) { failed++; printf("FAIL: "); printf(__VA_ARGS__); printf("\n"); } else { printf("ok:   "); printf(__VA_ARGS__); printf("\n"); } } while (0)

int main() {
  std::mt19937 rng(1);
  std::normal_distribution<float> noise(0.0f, 0.1f);  // 約 ±0.3 g 的雜訊

  {  // 1. 空秤靜止：顯示要一直是 0.0，不亂跳
    ScaleFilter f;
    int changes = 0; float last = 0, worst = 0;
    for (int i = 0; i < 300; i++) {
      float v = f.update(noise(rng));
      if (i > 20) { if (v != last) changes++; worst = fmaxf(worst, fabsf(v)); }
      last = v;
    }
    CHECK(worst <= 0.1f, "空秤 30 秒最大顯示 %.1f g", worst);
    CHECK(changes <= 6, "空秤 30 秒顯示變動 %d 次", changes);
  }

  {  // 2. 放上 300 g 的杯子：0.3 秒內到位，之後穩定
    ScaleFilter f;
    for (int i = 0; i < 30; i++) f.update(noise(rng));
    float v = 0; int k = 0;
    for (; k < 50; k++) { v = f.update(300 + noise(rng)); if (fabsf(v - 300) < 0.5f) break; }
    CHECK(k <= 3, "放上 300 g 後第 %d 筆就到位（%.1f）", k + 1, v);
    int changes = 0; float last = v;
    for (int i = 0; i < 100; i++) { v = f.update(300 + noise(rng)); if (i > 20 && v != last) changes++; last = v; }
    CHECK(fabsf(v - 300) <= 0.2f && changes <= 6, "300 g 靜止 8 秒：%.1f g，變動 %d 次", v, changes);
    for (int i = 0; i < 30; i++) f.update(300 + noise(rng));
    CHECK(f.isStable(), "300 g 靜止判定為穩定");
  }

  {  // 3. 注水：每秒 8 g（每筆 0.8 g），顯示落後不超過 1.5 g
    ScaleFilter f;
    for (int i = 0; i < 30; i++) f.update(noise(rng));
    float worst = 0;
    for (int i = 1; i <= 100; i++) {
      float truth = 0.8f * i;
      float v = f.update(truth + noise(rng));
      if (i > 5) worst = fmaxf(worst, truth - v);
    }
    CHECK(worst < 1.5f, "注水 8 g/s 最大落後 %.2f g", worst);
    CHECK(!f.isStable(), "注水中不算穩定");
  }

  {  // 4. 單筆尖峰（碰到桌子）：被中位數濾掉
    ScaleFilter f;
    for (int i = 0; i < 30; i++) f.update(100 + noise(rng));
    float v = f.update(150);
    float v2 = f.update(100 + noise(rng));
    CHECK(fabsf(v - 100) < 0.5f && fabsf(v2 - 100) < 0.5f, "單筆 +50 g 尖峰被忽略（%.1f, %.1f）", v, v2);
  }

  {  // 5. 空秤零點慢慢漂移 1 g（溫度），零點追蹤要抵銷
    ScaleFilter f;
    float v = 0, worst = 0;
    for (int i = 0; i < 1500; i++) {
      v = f.update(i * (1.0f / 1500) + noise(rng) * 0.5f);
      if (i > 20) worst = fmaxf(worst, fabsf(v));
    }
    CHECK(worst <= 0.2f, "零點漂移 1 g / 150 秒，顯示最多 %.1f g（追蹤量 %.2f g）", worst, f.zeroDrift());
  }

  {  // 6. 真的放上 1 g 的東西不會被零點追蹤吃掉
    ScaleFilter f;
    for (int i = 0; i < 50; i++) f.update(noise(rng) * 0.3f);
    float v = 0;
    for (int i = 0; i < 300; i++) v = f.update(1.0f + noise(rng) * 0.3f);
    CHECK(fabsf(v - 1.0f) <= 0.15f, "放 1 g 等 30 秒仍顯示 %.1f g", v);
  }

  printf(failed ? "\n%d 項失敗\n" : "\n全部通過\n", failed);
  return failed ? 1 : 0;
}
