const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function harness() {
  const source = fs.readFileSync(__dirname + '/app.js', 'utf8');
  const listeners = {};
  const element = () => ({ textContent: '', style: {},
    classList: { add() {}, remove() {}, contains: () => false }, setAttribute() {} });
  const context = vm.createContext({
    listen(name, handler) { listeners[name] = handler; },
    batchHadFailures: false, batchWasCancelled: false, batchRunning: true,
    queueData: [{ status: 'Pending' }], starts: 0,
    startBatch(auto, skip, only) { context.starts++; context.only = only; }, fetchQueue: async () => {}, renderQueue() {},
    document: { title: '', querySelector: () => null }, defaultTitle: 'HISTV',
    selectedRows: new Set(), chkAutoClear: { checked: false },
    announceStatus() {}, updateBatchButtons() {}, radioOutputMode: [],
    stopConfirm: { batchEnded() {} },
    intake: { settled: async read => read() }, batchNumber: 0, batchOnly: null, contextMenu: element(), syncSelectAll() {},
    selHdrMode: { value: 'auto' }, chkCompat: { checked: false },
    hdrCanTake: require('./hdr-options.js').hdrCanTake,
    invoke: async () => {}, console, $: () => element(),
    btnPause: element(), jobStatus: element(), statusCmd: element(), jobFile: element(),
    jobProgressText: element(), progressBar: element(), batchProgressBar: element(),
    progressBarContainer: element(), batchProgressBarContainer: element(),
  });
  for (const [begin, end] of [
    ['// Batch started', '// Batch progress (file count)'],
    ['// Batch finished', '// Overwrite prompt from backend'],
  ]) {
    const start = source.indexOf(begin);
    const stop = source.indexOf(end, start);
    assert.ok(start >= 0 && stop > start);
    vm.runInContext(source.slice(start, stop), context);
  }
  return { context, async finish(failed) {
    await listeners['batch-finished']({ payload: { failed } });
    await listeners['queue-sync-complete']();
  }, start() { listeners['batch-started'](); } };
}

test('failed batch never automatically restarts pending files', async () => {
  const h = harness();
  await h.finish(1);
  assert.equal(h.context.starts, 0);
  // Duplicate queue synchronization must not retry a stopped batch either.
  await h.finish(1);
  assert.equal(h.context.starts, 0);
});

test('successful batches still continue new files; manual restart clears failure state', async () => {
  const h = harness();
  await h.finish(1);
  h.start();
  assert.equal(h.context.batchHadFailures, false);
  await h.finish(0);
  assert.equal(h.context.starts, 1);
});

test('new files that cannot take the chosen HDR mode wait for Start', async () => {
  const h = harness();
  h.context.selHdrMode.value = 'hdr10';
  h.context.queueData = [{ id: 'sdr', status: 'Pending', videoCodec: 'h264' }];
  await h.finish(0);
  assert.equal(h.context.starts, 0);
});

test('one file that cannot take the HDR mode does not hold the others back', async () => {
  const h = harness();
  h.context.selHdrMode.value = 'hdr10';
  h.context.queueData = [{ id: 'sdr', status: 'Pending', videoCodec: 'h264' },
    { id: 'hdr', status: 'Pending', videoCodec: 'hevc', isHdr: true, colorTransfer: 'smpte2084', videoFormat: { bitDepth: 10 } }];
  await h.finish(0);
  assert.equal(h.context.starts, 1);
  assert.deepEqual([...h.context.only], ['hdr']);
});

test('user cancellation continues to block automatic continuation', async () => {
  const h = harness();
  h.context.batchWasCancelled = true;
  await h.finish(0);
  assert.equal(h.context.starts, 0);
});

test('a sync still waiting when another batch starts leaves it alone', async () => {
  const h = harness();
  await h.finish(0);
  const starts = h.context.starts;
  h.context.batchRunning = false;
  h.context.intake = { settled: async read => { h.start(); h.context.batchRunning = false; h.context.batchWasCancelled = true; await read(); } };
  await h.finish(0);
  assert.equal(h.context.starts, starts);
  assert.equal(h.context.batchWasCancelled, true);
});

test('a file added after the batch ended is not started by itself', async () => {
  const h = harness();
  h.context.queueData = [{ id: 'during', status: 'Pending' }];
  h.context.intake = { settled: async read => { h.context.queueData.push({ id: 'later', status: 'Pending' }); await read(); } };
  await h.finish(0);
  assert.equal(h.context.starts, 0);
});
