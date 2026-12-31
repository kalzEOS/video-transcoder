const test = require('node:test');
const assert = require('node:assert');
const { menuTargets, menuView, menuPosition } = require('./context-menu.js');

const file = (fileName, status = 'Pending') => ({ fileName, fullPath: `/v/${fileName}`, status });
const queue = [file('a.mp4'), file('b.mkv', 'Failed'), file('c.mp4', 'Done')];
const shown = view => Object.keys(view.show).filter(id => view.show[id]).sort();

test('a ticked row speaks for every tick, any other row for itself', () => {
  const ticked = new Set([2, 0]);
  assert.deepStrictEqual(menuTargets(queue, ticked, 0), [queue[0], queue[2]]);
  assert.deepStrictEqual(menuTargets(queue, ticked, 1), [queue[1]]);
  assert.deepStrictEqual(menuTargets(queue, ticked, -1), [queue[0], queue[2]]);
  assert.deepStrictEqual(menuTargets(queue, new Set(), -1), []);
  assert.deepStrictEqual([...ticked], [2, 0]);
});

test('empty space with nothing ticked offers only the list items', () => {
  const view = menuView(queue, []);
  assert.strictEqual(view.header, '');
  assert.deepStrictEqual(shown(view), ['ctx-clear-all', 'ctx-clear-completed', 'ctx-requeue-all']);
});

test('one file adds what applies to it', () => {
  const view = menuView(queue, [queue[1]]);
  assert.strictEqual(view.header, 'b.mkv');
  for (const id of ['ctx-open-source', 'ctx-reveal-source', 'ctx-requeue-selected',
    'ctx-remove-selected', 'ctx-repair-tags', 'ctx-deep-repair']) assert.ok(view.show[id], id);
  const waiting = menuView(queue, [queue[0]]);
  assert.ok(!waiting.show['ctx-requeue-selected'] && !waiting.show['ctx-repair-tags']);
});

test('several files drop Open and Reveal', () => {
  const view = menuView(queue, [queue[0], queue[1]]);
  assert.strictEqual(view.header, '2 ticked files');
  assert.ok(!view.show['ctx-open-source'] && !view.show['ctx-reveal-source']);
  assert.ok(view.show['ctx-remove-selected'] && view.show['ctx-repair-tags']);
});

test('nothing finished means no re-queue or clear completed', () => {
  const view = menuView([queue[0]], [queue[0]]);
  assert.deepStrictEqual(shown(view),
    ['ctx-open-source', 'ctx-remove-selected', 'ctx-reveal-source']);
});

test('Clear all drops out when Remove from list would do the same', () => {
  assert.ok(!menuView(queue, queue).show['ctx-clear-all']);
  assert.ok(menuView(queue, [queue[0], queue[1]]).show['ctx-clear-all']);
});

test('the menu stays inside the window', () => {
  const at = (x, y) => menuPosition(x, y, 200, 300, 1000, 800);
  assert.deepStrictEqual(at(100, 100), { left: 100, top: 100 });
  assert.deepStrictEqual(at(100, 700), { left: 100, top: 400 });
  assert.deepStrictEqual(at(950, 100), { left: 796, top: 100 });
  // Room neither below nor above: as low as it fits.
  assert.deepStrictEqual(menuPosition(10, 200, 200, 300, 1000, 400), { left: 10, top: 96 });
  assert.strictEqual(menuPosition(10, 50, 200, 900, 1000, 400).top, 4);
});
