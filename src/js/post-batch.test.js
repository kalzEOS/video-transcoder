const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');

// Runs the real post-batch listener against a queue that syncs late.
async function run(synced, state = {}) {
  let listener;
  const context = vm.createContext({
    listen(_, handler) { listener = handler; },
    queueData: [{ status: 'Done' }], started: [], skipPostAction: false,
    batchRunning: false, batchStarting: false, batchHadFailures: false,
    appendLog() {}, chkCompat: { checked: false }, selHdrMode: { value: 'auto' },
    hdrModeAvailability: require('./hdr-options.js').hdrModeAvailability, intake: { settled: async read => read() }, batchNumber: 0, batchOnly: null, ...state,
    startCountdown(action) { context.started.push(action); },
    async fetchQueue() { context.queueData = synced; },
  });
  const start = source.indexOf('// Post-batch action');
  const stop = source.indexOf('\n      });\n', start) + '\n      });\n'.length;
  vm.runInContext(source.slice(start, stop), context);
  await listener({ payload: { action: 'Shutdown', countdown: 0 } });
  return context.started;
}

test('the action waits for files added during the batch', async () => {
  assert.deepStrictEqual(await run([{ status: 'Done' }, { status: 'Pending' }]), []);
});

test('it runs when nothing is left, or nothing more will start', async () => {
  assert.deepStrictEqual(await run([{ status: 'Done' }]), ['Shutdown']);
  assert.deepStrictEqual(await run([{ status: 'Pending' }], { batchHadFailures: true }), ['Shutdown']);
});

test('it runs when what is left cannot take the chosen HDR mode', async () => {
  const sdr = { status: 'Pending', videoCodec: 'h264' };
  assert.deepStrictEqual(await run([sdr], { selHdrMode: { value: 'hdr10' } }), ['Shutdown']);
  assert.deepStrictEqual(await run([sdr], { selHdrMode: { value: 'auto' } }), []);
});

test('it never runs after Cancel or during another batch', async () => {
  assert.deepStrictEqual(await run([], { skipPostAction: true }), []);
  assert.deepStrictEqual(await run([], { batchRunning: true }), []);
});
