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

test('the name column takes the spare room until a width is chosen for it', () => {
  const { shownWidths } = require('./queue-columns.js');
  const auto = [36, 0, 90, 140];
  assert.deepEqual(shownWidths(auto, 1000), [36, 734, 90, 140]);
  assert.equal(shownWidths(auto, 300)[1], 220);
  assert.equal(auto[1], 0);
  const chosen = [36, 500, 90, 140];
  assert.deepEqual(shownWidths(chosen, 300), chosen);
});

test('saved widths are kept, including an unchosen name column', () => {
  const { readWidths } = require('./queue-columns.js');
  const storage = (value) => ({ getItem: (key) => (key === 'histv.queueColumnWidths.v3' ? value : null) });
  assert.deepEqual(readWidths(3, storage('[36,0,110]')), [36, 0, 110]);
  assert.deepEqual(readWidths(3, storage('[36,333,10]')), [36, 333, 70]);
  assert.equal(readWidths(3, storage(null))[1], 0);
});
