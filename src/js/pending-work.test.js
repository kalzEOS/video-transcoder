const test = require('node:test');
const assert = require('node:assert');
const { createPendingWork } = require('./pending-work.js');

test('idle waits for work started while it was waiting, failed or not', async () => {
  const work = createPendingWork();
  const order = [];
  let finishFirst, failSecond;
  work.track(new Promise(resolve => { finishFirst = resolve; }));
  const idle = work.idle().then(() => order.push('idle'));
  work.track(new Promise((_, reject) => { failSecond = reject; })).catch(() => order.push('failed'));
  finishFirst();
  await new Promise(setImmediate);
  assert.deepStrictEqual(order, []);
  failSecond(new Error('probe'));
  await idle;
  assert.deepStrictEqual(order, ['failed', 'idle']);
});

test('a read is repeated when more work starts during it', async () => {
  const work = createPendingWork();
  let reads = 0;
  await work.settled(async () => {
    if (++reads === 1) work.track(Promise.resolve());
  });
  assert.strictEqual(reads, 2);
});
