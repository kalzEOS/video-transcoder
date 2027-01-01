const test = require('node:test');
const assert = require('node:assert');
const { keepBatchStatuses } = require('./keep-statuses.js');

test('a re-fetch during a batch keeps the statuses already shown', () => {
  const shown = [{ id: 'a', status: 'Skipped' }, { id: 'b', status: 'Encoding' }, { id: 'c', status: 'Probing' }];
  const fetched = ['a', 'b', 'c', 'd'].map(id => ({ id, status: 'Pending' }));
  assert.deepStrictEqual(keepBatchStatuses(shown, fetched).map(item => item.status),
    ['Skipped', 'Encoding', 'Pending', 'Pending']);
});

// A function app.js calls from another file only exists if the page loads that file.
test('the page loads the helpers before app.js', () => {
  const page = require('node:fs').readFileSync(__dirname + '/../index.html', 'utf8');
  for (const name of ['keep-statuses', 'context-menu', 'pending-work', 'system-theme', 'batch-buttons']) {
    const at = page.indexOf(`src="js/${name}.js"`);
    assert.ok(at >= 0 && at < page.indexOf('src="js/app.js"'), name);
  }
});
