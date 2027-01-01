const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('a second start cannot replace the files of one still being asked about', async () => {
  const source = fs.readFileSync(__dirname + '/app.js', 'utf8');
  const start = source.indexOf('    async function startBatch(');
  const end = source.indexOf('    // True if it leaves a question open', start);
  assert.ok(start >= 0 && end > start);
  const asked = [];
  let finish;
  const context = vm.createContext({ startAsking: false,
    askThenStart: auto => { asked.push(auto); return new Promise(resolve => { finish = resolve; }); } });
  vm.runInContext(source.slice(start, end), context);

  const first = context.startBatch();
  await context.startBatch(true, true);
  assert.deepEqual(asked, [false]);
  // A question left on screen still counts.
  finish(true);
  await first;
  await context.startBatch(true, true);
  assert.deepEqual(asked, [false]);
  context.startAsking = false;
  context.startBatch(true, true);
  assert.deepEqual(asked, [false, true]);
});
