const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MINIMUMS, normalizeWidths, totalWidth } = require('./queue-columns.js');

test('column widths never collapse below readable minimums', () => {
  const widths = normalizeWidths(MINIMUMS.map(() => 1));
  assert.deepEqual(widths, MINIMUMS);
});

test('table width is the sum of the persisted column widths', () => {
  const widths = normalizeWidths([36, 400, 100, 140, 160, 90, 120, 130, 150]);
  assert.equal(totalWidth(widths), 1326);
});

test('the old default name column is widened once, chosen widths are kept', () => {
  const { readWidths } = require('./queue-columns.js');
  const storage = (data) => ({ getItem: (key) => data[key] ?? null });
  const v1 = 'histv.queueColumnWidths.v1';
  const v2 = 'histv.queueColumnWidths.v2';
  assert.equal(readWidths(3, storage({ [v1]: '[36,280,110]' }))[1], 420);
  assert.equal(readWidths(3, storage({ [v1]: '[36,333,110]' }))[1], 333);
  assert.equal(readWidths(3, storage({ [v1]: '[36,333,110]', [v2]: '[36,280,110]' }))[1], 280);
});
