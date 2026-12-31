const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { SYSTEM_THEME, resolveTheme } = require('./system-theme.js');

test('System follows light and dark, other themes stay', () => {
  assert.strictEqual(resolveTheme(SYSTEM_THEME, true), 'Default Dark');
  assert.strictEqual(resolveTheme(SYSTEM_THEME, false), 'Default Light');
  assert.strictEqual(resolveTheme('Nord', false), 'Nord');
});

test('both themes System picks are shipped', () => {
  const dir = __dirname + '/../../src-tauri/themes/';
  const names = fs.readdirSync(dir).map(file => JSON.parse(fs.readFileSync(dir + file)).name);
  for (const dark of [true, false]) assert.ok(names.includes(resolveTheme(SYSTEM_THEME, dark)));
});
