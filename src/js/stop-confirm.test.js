const test = require('node:test');
const assert = require('node:assert');
const { createStopConfirm } = require('./stop-confirm.js');

function setup() {
  const shown = [];
  let hidden = 0;
  const confirm = createStopConfirm(warning => shown.push(warning.confirm), () => hidden++);
  return { confirm, shown, hidden: () => hidden };
}

test('goes ahead only when confirmed', async () => {
  const { confirm } = setup();
  const no = confirm.ask('cancel');
  confirm.answer(false);
  assert.strictEqual(await no, false);
  const yes = confirm.ask('cancel');
  confirm.answer(true);
  assert.strictEqual(await yes, true);
});

test('a skip question is withdrawn when the next file starts', async () => {
  const { confirm, hidden } = setup();
  const skip = confirm.ask('skip');
  confirm.fileChanged();
  assert.strictEqual(await skip, false);
  assert.strictEqual(hidden(), 1);
});

test('a question from the app withdraws either one', async () => {
  const { confirm, hidden } = setup();
  const cancel = confirm.ask('cancel');
  confirm.interrupted();
  assert.strictEqual(await cancel, false);
  assert.strictEqual(hidden(), 1);
});

test('a cancel question stays open across files and closes with the batch', async () => {
  const { confirm, shown, hidden } = setup();
  const cancel = confirm.ask('cancel');
  confirm.fileChanged();
  assert.strictEqual(hidden(), 0);
  assert.strictEqual(await confirm.ask('skip'), false);
  assert.deepStrictEqual(shown, ['Cancel Encoding']);
  assert.strictEqual(confirm.batchEnded(), true);
  assert.strictEqual(await cancel, false);
  assert.strictEqual(confirm.batchEnded(), false);
});
