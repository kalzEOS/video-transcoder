const { test } = require('node:test');
const assert = require('node:assert/strict');
const { save, load } = require('./encoder-cache.js');

test('the last detected encoders are reused, and bad data is ignored', () => {
  let stored = null;
  const storage = { getItem: () => stored, setItem: (_, v) => { stored = v; } };
  assert.deepEqual(load(storage), []);
  save([{ name: 'h264_vaapi' }], storage);
  assert.deepEqual(load(storage), [{ name: 'h264_vaapi' }]);
  stored = '{broken';
  assert.deepEqual(load(storage), []);
});
