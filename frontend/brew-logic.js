// 沖煮流程的純邏輯：給配方、已經過的秒數、目前重量，算出畫面該顯示什麼。
// 不碰 DOM，瀏覽器和 node 測試共用。
//
// 時間軸從「偵測到開始注水」起算。每一段的 wait 是「這一段開始注水後，隔幾秒開始下一段」，
// 所以整個流程的時間表是固定的，倒得快慢不影響總時間。

export const NEAR_GRAMS = 15;     // 這一段剩多少克時提醒「準備停」
export const STOP_TOLERANCE = 5;   // 預設離目標幾克以內就算達標，顯示「停」（使用者可在設定改）
export const MAX_STOP_TOLERANCE = 10;
export const COUNTDOWN_SECS = 3;  // 下一段開始前幾秒跳出倒數
export const START_DELTA = 2;     // 重量比歸零後多幾克就視為開始注水

export function schedule(recipe) {
  let t = 0;
  let cum = 0;
  return recipe.steps.map((s, i) => {
    const start = t;
    cum += s.grams;
    t += s.wait;
    const last = i === recipe.steps.length - 1;
    return { index: i, start, end: last ? null : t, grams: s.grams, target: cum, last };
  });
}

// phase:
//   pour       注水中
//   near       這一段剩不到 NEAR_GRAMS，準備停
//   wait       離目標 tolerance 克以內（或已超過），等下一段
//   countdown  下一段開始前 COUNTDOWN_SECS 秒
//   done       最後一段達標（同樣是 tolerance 克以內）
export function brewView(recipe, elapsed, grams, tolerance = STOP_TOLERANCE) {
  const steps = schedule(recipe);
  let cur = steps[0];
  for (const s of steps) if (s.start <= elapsed) cur = s;

  const remaining = Math.max(0, cur.target - grams);
  const toNext = cur.end === null ? null : Math.max(0, cur.end - elapsed);

  const reached = remaining <= tolerance;

  let phase;
  if (cur.last && reached) phase = 'done';
  else if (toNext !== null && toNext <= COUNTDOWN_SECS) phase = 'countdown';
  else if (reached) phase = 'wait';
  else if (remaining <= NEAR_GRAMS) phase = 'near';
  else phase = 'pour';

  return {
    step: cur.index,
    stepCount: steps.length,
    phase,
    target: cur.target,
    stepGrams: cur.grams,
    remaining,
    toNext,
    total: steps[steps.length - 1].target,
  };
}

// 設定值不合理（空白、非數字、超出範圍）時回傳 null
export function parseTolerance(value) {
  if (value === null || String(value).trim() === '') return null;
  const n = Number(value);
  return n >= 0 && n <= MAX_STOP_TOLERANCE ? n : null;
}

export function formatTime(secs) {
  const s = Math.max(0, Math.floor(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
