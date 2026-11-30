// 跑法：node --test frontend/test/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, brewView, formatTime } from '../brew-logic.js';

const kasuya = { steps: [60, 60, 60, 60, 60].map((g, i) => ({ grams: g, wait: i < 4 ? 45 : 0 })) };

test('時間表：每 45 秒一段，目標是累計克數', () => {
  const s = schedule(kasuya);
  assert.deepEqual(s.map((x) => x.start), [0, 45, 90, 135, 180]);
  assert.deepEqual(s.map((x) => x.target), [60, 120, 180, 240, 300]);
  assert.equal(s[4].end, null);
});

test('第一段：注水 → 剩 15 g 準備停 → 達標等待', () => {
  assert.equal(brewView(kasuya, 2, 10).phase, 'pour');
  assert.equal(brewView(kasuya, 5, 44.9).phase, 'pour');
  const near = brewView(kasuya, 6, 45);
  assert.equal(near.phase, 'near');
  assert.equal(near.remaining, 15);
  const wait = brewView(kasuya, 10, 60.3);
  assert.equal(wait.phase, 'wait');
  assert.equal(wait.remaining, 0);
  assert.equal(wait.toNext, 35);
});

test('下一段開始前 3 秒進入倒數，時間到就換段', () => {
  assert.equal(brewView(kasuya, 41.9, 60).phase, 'wait');
  const c = brewView(kasuya, 42, 60);
  assert.equal(c.phase, 'countdown');
  assert.equal(c.toNext, 3);
  const next = brewView(kasuya, 45, 60);
  assert.equal(next.step, 1);
  assert.equal(next.phase, 'pour');
  assert.equal(next.target, 120);
  assert.equal(next.remaining, 60);
});

test('這一段沒倒完時間就到：照時間表換段，目標仍是累計值', () => {
  const v = brewView(kasuya, 46, 30);
  assert.equal(v.step, 1);
  assert.equal(v.remaining, 90);
});

test('最後一段達標才算完成，之前不會有倒數', () => {
  assert.equal(brewView(kasuya, 185, 250).phase, 'pour');
  assert.equal(brewView(kasuya, 400, 290).phase, 'near');
  assert.equal(brewView(kasuya, 190, 300).phase, 'done');
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(75.9), '1:15');
});
