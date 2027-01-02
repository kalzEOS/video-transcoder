const test = require('node:test');
const assert = require('node:assert');
const { plainNotes } = require('./updater.js');

test('release notes are shown without Markdown', () => {
  const body = '# Changes:\r\n\r\nNew things.\r\n\r\n\r\n## Also\r\n- **Skip** `x` ([their commit](https://example.com/a))\r\n';
  assert.strictEqual(plainNotes(body), 'New things.\n\nAlso\n- Skip x (their commit)');
});
