const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCompatHdrMemory, hdrModeAvailability } = require('./hdr-options.js');

test('turning Compatibility off restores the previous HDR mode', () => {
  for (const mode of ['auto', 'hdr10', 'hdr10plus', 'sdr']) {
    const memory = createCompatHdrMemory();
    assert.equal(memory.apply(mode, true), 'sdr');
    assert.equal(memory.apply('sdr', true), 'sdr');
    assert.equal(memory.apply('sdr', false), mode);
  }
});

test('presets without Compatibility keep the selection', () => {
  assert.equal(createCompatHdrMemory().apply('hdr10plus', false), 'hdr10plus');
});

test('an explicit HDR choice replaces the remembered one', () => {
  const memory = createCompatHdrMemory();
  memory.apply('hdr10', true);
  memory.forget();
  assert.equal(memory.apply('auto', false), 'auto');
});

test('only compatible queued sources enable HDR10+ while early metadata absence remains inconclusive', () => {
  const file = { status: 'Pending', videoCodec: 'hevc', videoFormat: { bitDepth: 10 },
    isHdr: true, colorTransfer: 'smpte2084', fullPath: '/tmp/movie.mkv', hasHdr10plus: false };
  assert.deepEqual(hdrModeAvailability([file], false), { hdr10Reason: '', hdr10plusReason: '' });
  assert.match(hdrModeAvailability([file, { ...file, videoCodec: 'av1' }], false).hdr10plusReason, /HEVC/);
  assert.match(hdrModeAvailability([file], true).hdr10Reason, /Compatibility/);
  assert.match(hdrModeAvailability([{ ...file, videoFormat: { bitDepth: 8 } }], false).hdr10Reason, /10-bit/);
  assert.match(hdrModeAvailability([{ ...file, isHdr: false, colorTransfer: 'bt709' }], false).hdr10plusReason, /HDR10\/PQ/);
  assert.match(hdrModeAvailability([{ ...file, videoCodec: 'h264' }], false).hdr10Reason, /supported HDR encoder/);
  assert.equal(hdrModeAvailability([{ ...file, fullPath: '/tmp/movie.m2ts' }], false).hdr10plusReason, '');
});
