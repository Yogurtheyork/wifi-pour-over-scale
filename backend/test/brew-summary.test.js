// 跑法：node --test backend/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeBrew } = require('../brew-summary');
const { buildPrompt } = require('../feedback');

const recipe = { name: '三段', steps: [{ grams: 40, wait: 30 }, { grams: 80, wait: 20 }, { grams: 80, wait: 0 }] };

// 模擬一次沖煮：每段以 4 g/s 注水，第二段超倒到 126 g（目標 120）
function fakeCurve() {
  const pts = [];
  const target = (t) => (t < 30 ? 40 : t < 50 ? 126 : 200);
  const start = (t) => (t < 30 ? 0 : t < 50 ? 30 : 50);
  const from = (t) => (t < 30 ? 0 : t < 50 ? 40 : 126);
  for (let t = 0; t <= 80; t += 0.5) pts.push([t, Math.min(target(t), from(t) + 4 * (t - start(t)))]);
  return pts;
}

test('每段達標時間、流速與超倒', () => {
  const s = summarizeBrew(recipe, fakeCurve());
  assert.equal(s.plannedWater, 200);
  assert.equal(s.finalGrams, 200);
  assert.equal(s.steps.length, 3);
  assert.equal(s.steps[0].reachedAt, 10);
  assert.equal(s.steps[0].flowGramsPerSec, 4);
  assert.equal(s.steps[1].targetGrams, 120);
  assert.equal(s.steps[1].overshootGrams, 6);
  assert.equal(s.steps[2].plannedStart, 50);
});

test('沒有曲線也不會壞', () => {
  const s = summarizeBrew(recipe, []);
  assert.equal(s.finalGrams, 0);
  assert.equal(s.steps[0].reachedAt, null);
});

test('prompt 帶入配方、整理數據與口味', () => {
  const prev = [{ at: '2026-12-17T08:00:00Z', grind: '中細', totalGrams: 205, seconds: 70, rating: 2, taste: { tags: ['偏苦'] },
    summary: summarizeBrew(recipe, fakeCurve()) }];
  const p = buildPrompt(recipe, { curve: fakeCurve(), beans: '耶加雪菲', grind: '中', rating: 4, taste: { tags: ['偏酸'], text: '後段澀' } }, prev);
  assert.match(p, /配方：三段/);
  assert.match(p, /overshootGrams/);
  assert.match(p, /這次的設定：豆子 耶加雪菲、研磨 中/);
  assert.match(p, /口味 偏酸（後段澀）；評分 4\/5/);
  assert.match(p, /同配方前 1 次.*\n  1\. 2026-12-17：研磨 中細.*超倒 0\/6\/0 g；口味 偏苦；評分 2\/5/);
});
