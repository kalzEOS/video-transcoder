const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCustomCommandGate } = require('./custom-command.js');

test('an old saved command is held until chosen again', () => {
  const gate = createCustomCommandGate();
  assert.deepEqual(gate.load({ postAction: 'Custom Command' }), { postAction: 'None', held: true });
  assert.equal(gate.isReady(), false);
  gate.choose();
  assert.equal(gate.isReady(), true);
});

test('a chosen command and other actions load unchanged', () => {
  const gate = createCustomCommandGate();
  assert.deepEqual(gate.load({ postAction: 'Custom Command', customCommandReady: true }),
    { postAction: 'Custom Command', held: false });
  assert.deepEqual(gate.load({ postAction: 'Sleep' }), { postAction: 'Sleep', held: false });
});
