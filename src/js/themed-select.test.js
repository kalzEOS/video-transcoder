const { test } = require('node:test');
const assert = require('node:assert/strict');
const { step } = require('./themed-select.js');

test('arrow keys skip disabled options and stop at either end', () => {
  const options = [{}, { disabled: true }, {}];
  assert.equal(step(options, 0, 1), 2);
  assert.equal(step(options, 2, -1), 0);
  assert.equal(step(options, 2, 1), 2);
  assert.equal(step(options, 0, -1), 0);
  assert.equal(step(options, -1, 1), 0);
});
