const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createDestructiveGate } = require('./destructive-confirm.js');

function harness(answer = true) {
  const asked = [];
  const gate = createDestructiveGate();
  const run = choice => gate({ deleteSource: false, replaceSource: false, autoContinue: false, ...choice },
    async warning => { asked.push(warning.title); return answer; });
  return { asked, run };
}

test('keeping originals never asks', async () => {
  const { asked, run } = harness();
  assert.equal(await run({}), true);
  assert.deepEqual(asked, []);
});

test('every manual start that removes originals asks, and No stops it', async () => {
  const { asked, run } = harness(false);
  assert.equal(await run({ deleteSource: true }), false);
  assert.equal(await run({ replaceSource: true }), false);
  assert.deepEqual(asked, ['Delete Source Files', 'Replace Source Files']);
});

test('auto-continue asks only when the choice was not confirmed', async () => {
  const { asked, run } = harness();
  await run({ deleteSource: true });
  await run({ deleteSource: true, autoContinue: true });
  assert.equal(asked.length, 1);
  await run({ replaceSource: true, autoContinue: true });
  assert.equal(asked.length, 2);
});
