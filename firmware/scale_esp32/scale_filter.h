// 重量濾波：把 HX711 每 100 ms 一筆、會跳動的讀數，變成穩定、0.1 g 解析度的顯示值。
// 純 C++，不依賴 Arduino，電腦上也能測：firmware/test/filter_test.cpp
//
// 流程（每一筆新讀數跑一次 update）：
//   1. 中位數（最近 3 筆）：去掉單筆尖峰雜訊
//   2. 自適應平滑：靜止時強力平均（數字不亂跳），重量一變就放寬，變很多直接跟上（注水不延遲）
//   3. 穩定判斷：最近 1 秒變化都很小才算「穩定」
//   4. 零點追蹤：穩定且非常接近 0 時，慢慢把零點拉回 0（抵銷溫度漂移）
//   5. 顯示遲滯：顯示值差 0.08 g 以上才更新，避免末位在 x.x4 / x.x5 之間來回跳
#pragma once
#include <math.h>

struct ScaleFilterConfig {
  float snapGrams = 2.0f;        // 和平滑值差超過這個就直接跳過去（放杯子、注水）
  float fastGrams = 0.4f;        // 差超過這個用快速平滑
  float alphaFast = 0.6f;
  float alphaSlow = 0.15f;
  float stableGrams = 0.15f;     // 最近 STABLE_N 筆的變化都小於這個才算穩定
  float zeroBand = 0.3f;         // 零點追蹤只在 ±0.3 g 內動作
  float zeroRate = 0.05f;        // 每筆把殘差拉回 5%
  float zeroLimit = 3.0f;        // 自上次歸零後最多追蹤 ±3 g，超過就不追（避免吃掉真正的重量）
  float hysteresis = 0.08f;
};

class ScaleFilter {
 public:
  static const int STABLE_N = 10;  // 10 Hz → 1 秒

  explicit ScaleFilter(ScaleFilterConfig c = ScaleFilterConfig()) : cfg(c) { reset(); }

  // 歸零或校正後呼叫：清掉所有歷史
  void reset() {
    n = 0;
    ema = 0;
    zero = 0;
    shown = 0;
    histLen = 0;
    stable = false;
  }

  // grams：已扣掉歸零 offset、除以校正係數的原始克數
  // 回傳：要顯示/發送的克數（已四捨五入到 0.1 g）
  float update(float grams) {
    // 1. 中位數
    med[n % 3] = grams;
    n++;
    float m = grams;
    if (n >= 3) m = median3(med[0], med[1], med[2]);

    // 2. 自適應平滑
    if (n == 1) {
      ema = m;
    } else {
      float d = fabsf(m - ema);
      if (d > cfg.snapGrams) ema = m;
      else ema += (d > cfg.fastGrams ? cfg.alphaFast : cfg.alphaSlow) * (m - ema);
    }

    // 3. 穩定判斷
    hist[histPos] = ema;
    histPos = (histPos + 1) % STABLE_N;
    if (histLen < STABLE_N) histLen++;
    stable = false;
    if (histLen == STABLE_N) {
      float lo = hist[0], hi = hist[0];
      for (int i = 1; i < STABLE_N; i++) { lo = fminf(lo, hist[i]); hi = fmaxf(hi, hist[i]); }
      stable = (hi - lo) < cfg.stableGrams;
    }

    // 4. 零點追蹤
    float v = ema - zero;
    if (stable && fabsf(v) < cfg.zeroBand && fabsf(zero + cfg.zeroRate * v) < cfg.zeroLimit) {
      zero += cfg.zeroRate * v;
      v = ema - zero;
    }

    // 5. 顯示遲滯
    if (!stable || fabsf(v - shown) >= cfg.hysteresis) shown = v;
    float out = roundf(shown * 10.0f) / 10.0f;
    if (out == 0.0f) out = 0.0f;  // 不要顯示 -0.0
    return out;
  }

  bool isStable() const { return stable; }
  float zeroDrift() const { return zero; }

 private:
  static float median3(float a, float b, float c) {
    return fmaxf(fminf(a, b), fminf(fmaxf(a, b), c));
  }

  ScaleFilterConfig cfg;
  float med[3];
  long n;
  float ema, zero, shown;
  float hist[STABLE_N];
  int histPos = 0, histLen;
  bool stable;
};
