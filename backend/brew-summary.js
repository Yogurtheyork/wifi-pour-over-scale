// 從一次沖煮的重量曲線，整理出每一段的實際表現，給 LLM 和網頁用。
// 純函式，不碰網路：node --test backend/test/*.test.js
//
// curve：[[秒, 克], ...]，秒數從偵測到第一次注水起算（前端每 0.5 秒記一筆）
// tolerance：離目標幾克以內算達標（前端設定的值；舊紀錄沒有就用 0.5）
// recipe.steps：[{ grams, wait }]，wait 是這一段開始後隔幾秒開始下一段

function schedule(recipe) {
  let t = 0;
  let cum = 0;
  return recipe.steps.map((s, i) => {
    const start = t;
    cum += s.grams;
    t += s.wait;
    return { index: i, start, end: i === recipe.steps.length - 1 ? null : t, grams: s.grams, target: cum };
  });
}

const round1 = (x) => Math.round(x * 10) / 10;

function summarizeBrew(recipe, curve, tolerance = 0.5) {
  const steps = schedule(recipe);
  const pts = (curve || []).filter((p) => Array.isArray(p) && p.length >= 2 && isFinite(p[0]) && isFinite(p[1]));
  const at = (t) => {  // t 秒時的重量（取 t 之前最後一筆）
    let g = 0;
    for (const [s, w] of pts) { if (s <= t) g = w; else break; }
    return g;
  };

  const out = steps.map((s) => {
    const windowEnd = s.end ?? (pts.length ? pts[pts.length - 1][0] : s.start);
    const before = at(s.start);
    // 這一段第一次達標的時間
    const hit = pts.find(([t, g]) => t >= s.start - 1 && g >= s.target - tolerance);
    const reachedAt = hit ? hit[0] : null;
    const pourSecs = reachedAt === null ? null : Math.max(0, reachedAt - s.start);
    const endGrams = at(windowEnd);
    return {
      step: s.index + 1,
      plannedStart: s.start,
      targetGrams: s.target,
      gramsAtStart: round1(before),
      reachedAt: reachedAt === null ? null : round1(reachedAt),
      pourSeconds: pourSecs === null ? null : round1(pourSecs),
      flowGramsPerSec: pourSecs ? round1((hit[1] - before) / pourSecs) : null,
      gramsAtEnd: round1(endGrams),
      overshootGrams: round1(endGrams - s.target),
    };
  });

  const last = pts.length ? pts[pts.length - 1] : [0, 0];
  const total = steps[steps.length - 1].target;
  return {
    plannedWater: total,
    finalGrams: round1(last[1]),
    totalSeconds: Math.round(last[0]),
    lastStepPlannedStart: steps[steps.length - 1].start,
    steps: out,
  };
}

module.exports = { summarizeBrew, schedule };
