// The other tests run slices of the page scripts, so a script that no longer
// parses would pass them. This reads each file whole.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('every page script parses', () => {
  for (const name of fs.readdirSync(__dirname)) {
    if (!name.endsWith('.js') || name.endsWith('.test.js')) continue;
    const file = path.join(__dirname, name);
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file });
  }
});

test('the page holds no unresolved merge', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.doesNotMatch(page, /^(<{7}|>{7}) /m);
});
