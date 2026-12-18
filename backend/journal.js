// 沖煮日記：每次沖煮存一筆，可以補寫豆子、粉量、評分、心得，累積起來回頭看。
// 純函式，不碰檔案：node --test backend/test/

const str = (v, max) => (v === undefined || v === null ? undefined : String(v).trim().slice(0, max));
const num = (v, lo, hi) => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 10) / 10 : undefined;
};

// 使用者可以改的欄位（沖之前填、沖完補寫都用這個）
function cleanEntry(b = {}) {
  const out = {
    beans: str(b.beans, 60),          // 豆子：名稱、產區、烘焙度
    dose: num(b.dose, 1, 100),        // 粉量 g
    grind: str(b.grind, 30),          // 研磨度（磨豆機刻度或粗細）
    tempC: num(b.tempC, 50, 100),     // 水溫
    notes: str(b.notes, 500),         // 心得
  };
  if (b.rating === null) out.rating = null;
  else if (b.rating !== undefined) {
    const r = Math.round(Number(b.rating));
    if (r >= 1 && r <= 5) out.rating = r;
  }
  if (b.taste && typeof b.taste === 'object') {
    out.taste = {
      tags: Array.isArray(b.taste.tags) ? b.taste.tags.map((t) => String(t).slice(0, 10)).slice(0, 8) : [],
      text: str(b.taste.text, 300) || '',
    };
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

// 日記清單只回摘要，不帶整條重量曲線
function listItem(b) {
  return {
    id: b.id,
    at: b.at,
    recipeId: b.recipeId,
    recipeName: b.recipeName,
    totalGrams: b.totalGrams,
    seconds: b.seconds,
    beans: b.beans,
    dose: b.dose,
    rating: b.rating ?? null,
    tags: b.taste?.tags || [],
    hasFeedback: !!b.feedback,
  };
}

// 同一個配方、比這筆早的最近 n 筆（給 AI 比較用）
function previousBrews(brews, brew, n = 3) {
  return brews
    .filter((x) => x.id !== brew.id && String(x.recipeId) === String(brew.recipeId) && x.id < brew.id)
    .sort((a, b) => b.id - a.id)
    .slice(0, n);
}

function stats(brews) {
  const rated = brews.filter((b) => b.rating);
  const weekAgo = Date.now() - 7 * 864e5;
  return {
    cups: brews.length,
    thisWeek: brews.filter((b) => new Date(b.at).getTime() >= weekAgo).length,
    avgRating: rated.length ? Math.round((rated.reduce((a, b) => a + b.rating, 0) / rated.length) * 10) / 10 : null,
  };
}

module.exports = { cleanEntry, listItem, previousBrews, stats };
