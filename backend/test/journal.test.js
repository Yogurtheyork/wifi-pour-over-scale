// 跑法：node --test backend/test/
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanEntry, listItem, previousBrews, stats } = require('../journal');

test('cleanEntry 只留允許的欄位並檢查範圍', () => {
  const e = cleanEntry({ beans: ' 耶加雪菲 ', dose: '15.25', tempC: 200, rating: 9, notes: 'x'.repeat(600), hack: 1, taste: { tags: ['偏酸', 3], text: '好' } });
  assert.equal(e.beans, '耶加雪菲');
  assert.equal(e.dose, 15.3);
  assert.equal(e.tempC, undefined);
  assert.equal(e.rating, undefined);
  assert.equal(e.notes.length, 500);
  assert.equal(e.hack, undefined);
  assert.deepEqual(e.taste, { tags: ['偏酸', '3'], text: '好' });
  assert.deepEqual(cleanEntry({ rating: null }), { rating: null });
  assert.equal(cleanEntry({ rating: 4 }).rating, 4);
});

test('listItem 不帶曲線', () => {
  const li = listItem({ id: 1, at: 'x', curve: [[0, 0]], taste: { tags: ['偏酸'] }, feedback: { text: 'a' } });
  assert.equal(li.curve, undefined);
  assert.deepEqual(li.tags, ['偏酸']);
  assert.equal(li.hasFeedback, true);
});

test('previousBrews 只找同配方、比較早的，新到舊', () => {
  const brews = [{ id: 1, recipeId: 'a' }, { id: 2, recipeId: 'b' }, { id: 3, recipeId: 'a' }, { id: 4, recipeId: 'a' }, { id: 5, recipeId: 'a' }];
  assert.deepEqual(previousBrews(brews, brews[3]).map((b) => b.id), [3, 1]);
});

test('stats', () => {
  const now = new Date().toISOString();
  assert.deepEqual(stats([{ at: now, rating: 4 }, { at: '2020-01-01', rating: 3 }, { at: now }]), { cups: 3, thisWeek: 2, avgRating: 3.5 });
});
