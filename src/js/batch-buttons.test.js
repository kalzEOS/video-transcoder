const test = require('node:test');
const assert = require('node:assert');
const { batchButtons, waitingLabels, filesToJudge } = require('./batch-buttons.js');

const queue = ['Done', 'Pending', 'Encoding', 'Pending'].map((status, i) => ({ id: 'f' + i, status }));

test('with nothing ticked Start takes every pending file and Skip the current one', () => {
  const state = batchButtons(queue, new Set());
  assert.strictEqual(state.startLabel, 'Start all (2)');
  assert.strictEqual(state.startOnly, null);
  assert.strictEqual(state.skipLabel, 'Skip current');
  assert.strictEqual(state.skipIds, null);
  assert.strictEqual(batchButtons([queue[0]], new Set()).startLabel, 'Start');
});

test('ticks narrow Start and Skip', () => {
  const state = batchButtons(queue, new Set([3, 0, 2]));
  assert.strictEqual(state.startLabel, 'Start selected (1)');
  assert.deepStrictEqual(state.startOnly, ['f3']);
  assert.strictEqual(state.skipLabel, 'Skip selected (2)');
  assert.deepStrictEqual(state.skipIds, ['f2', 'f3']);
});

test('ticked finished files start nothing', () => {
  const state = batchButtons(queue, new Set([0]));
  assert.strictEqual(state.startCount, 0);
  assert.deepStrictEqual(state.startOnly, []);
  assert.deepStrictEqual(state.skipIds, []);
});

test('in a batch of chosen files Skip leaves the others alone', () => {
  const run = { only: true, ids: new Set(['f2']) };
  assert.deepStrictEqual(batchButtons(queue, new Set([2, 3]), run).skipIds, ['f2']);
  assert.deepStrictEqual(batchButtons(queue, new Set([2, 3]), { only: false, ids: run.ids }).skipIds, ['f2', 'f3']);
});

test('Skip selected stays open until what it said stops being true', async () => {
  const { createStopConfirm } = require('./stop-confirm.js');
  let hidden = 0;
  const stop = createStopConfirm(() => {}, () => hidden++);
  const waiting = stop.ask('skipSelected', { count: 2, current: false, ids: ['f2', 'f3'] });
  stop.fileChanged();
  stop.encoding('f1');
  assert.strictEqual(hidden, 0);
  stop.encoding('f2');
  assert.strictEqual(await waiting, false);
  const current = stop.ask('skipSelected', { count: 1, current: true, ids: ['f1'] });
  stop.fileChanged();
  assert.strictEqual(await current, false);
});

test('waiting files read Ready until a run will reach them', () => {
  const list = ['Encoding', 'Pending', 'Pending'].map((status, i) => ({ id: 'f' + i, status }));
  const ids = new Set(['f0', 'f1']);
  assert.deepStrictEqual(waitingLabels(list), [null, 'Ready', 'Ready']);
  assert.deepStrictEqual(waitingLabels(list, { only: true, ids }), [null, 'Queued', 'Ready']);
  assert.deepStrictEqual(waitingLabels(list, { only: false, ids }), [null, 'Queued', 'Queued']);
  assert.deepStrictEqual(waitingLabels(list, { only: false, ids, cancelled: true }), [null, 'Ready', 'Ready']);
  list[0].status = 'Failed';
  assert.deepStrictEqual(waitingLabels(list, { only: false, ids }), [null, 'Queued', 'Ready']);
});

test('HDR choices are judged by the files that would be converted', () => {
  const { hdrModeAvailability } = require('./hdr-options.js');
  const hdr = { status: 'Pending', videoCodec: 'hevc', videoFormat: { bitDepth: 10 }, isHdr: true, colorTransfer: 'smpte2084' };
  const list = [{ ...hdr, id: 'a' }, { ...hdr, id: 'b', isHdr: false, colorTransfer: 'bt709' }];
  const reason = (ticked, run) => hdrModeAvailability(filesToJudge(list, ticked, run), false).hdr10Reason;
  assert.strictEqual(reason(new Set([0])), '');
  assert.notStrictEqual(reason(new Set()), '');
  assert.notStrictEqual(reason(new Set([1])), '');
  assert.strictEqual(reason(new Set([1]), new Set(['a'])), '');
});

test('added files that cannot take the chosen settings read Ready', () => {
  const list = ['Encoding', 'Pending', 'Pending'].map((status, i) => ({ id: 'f' + i, status }));
  const run = { only: false, ids: new Set(['f0']), canTake: item => item.id === 'f2' };
  assert.deepStrictEqual(waitingLabels(list, run), [null, 'Ready', 'Queued']);
});

test('Skip current is off while paused between files', () => {
  const run = { only: false, ids: new Set(['f1', 'f2']), between: true };
  assert.strictEqual(batchButtons(queue, new Set(), run).canSkip, false);
  assert.strictEqual(batchButtons(queue, new Set(), { ...run, between: false }).canSkip, true);
  // A ticked file can still be skipped.
  assert.strictEqual(batchButtons(queue, new Set([2]), run).canSkip, true);
});

test('Start selected waits until every ticked file has been analyzed', () => {
  const list = ['Pending', 'Probing', 'Pending'].map((status, i) => ({ id: 'f' + i, status }));
  assert.strictEqual(batchButtons(list, new Set([0, 1])).reading, true);
  assert.strictEqual(batchButtons(list, new Set([0, 2])).reading, false);
  assert.strictEqual(batchButtons(list, new Set()).reading, false);
});

test('a file still being analyzed can be skipped during a run of all files', () => {
  const list = ['Encoding', 'Probing'].map((status, i) => ({ id: 'f' + i, status }));
  const run = { only: false, ids: new Set(['f0']) };
  assert.deepStrictEqual(batchButtons(list, new Set([1]), run).skipIds, ['f1']);
  assert.deepStrictEqual(batchButtons(list, new Set([1]), { ...run, only: true }).skipIds, []);
});
