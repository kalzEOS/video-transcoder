const { test } = require('node:test');
const assert = require('node:assert/strict');
const { save, restore } = require('./theme-cache.js');

test('the saved theme colours come back on the next start', () => {
  const data = new Map();
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  const fresh = { style: { cssText: '' } };
  restore(storage, fresh);
  assert.equal(fresh.style.cssText, '');
  save(storage, { style: { cssText: '--background: #2E3440;' } });
  restore(storage, fresh);
  assert.equal(fresh.style.cssText, '--background: #2E3440;');
});
