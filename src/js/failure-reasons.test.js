const test = require('node:test');
const assert = require('node:assert');
const { explainFailure, createFailureLog } = require('./failure-reasons.js');

test('common refusals are put in plain words with a way forward', () => {
  const tag = explainFailure('  ERROR: The new file is missing the "purl" tag. Your original file was not changed.');
  assert.match(tag.message, /"purl" tag/);
  assert.match(tag.tip, /Delete source/);
  const cover = explainFailure('  ERROR: The new file is missing the cover art. Your original file was not changed.');
  assert.strictEqual(cover.message, 'The new file would have lost the cover art.');
  assert.match(explainFailure('  ERROR: Unsupported source pixel layout (bgra); blocked').message, /color format/);
  assert.match(explainFailure('  ERROR: Compatibility mode cannot preserve this source.').tip, /Compatibility/);
});

test('an unknown error is shown as reported', () => {
  assert.strictEqual(explainFailure('  ERROR: Something new').detail, 'Something new');
});

test('each file gets its own reason, and a retry clears it', () => {
  const log = createFailureLog();
  log.line('  ERROR: Output file not found after encode');
  log.status('a', 'Failed');
  log.status('b', 'Encoding');
  log.line('  ERROR: This FFmpeg has no AV1 software encoder (libsvtav1).');
  log.status('b', 'Failed');
  assert.match(log.get('a').detail, /not found/);
  assert.match(log.get('b').message, /AV1/);
  log.status('a', 'Pending');
  assert.strictEqual(log.get('a'), undefined);
});

test('the cause decides the advice, not the step it happened in', () => {
  const say = line => explainFailure(line).message;
  assert.match(say('  ERROR: HDR10+ preservation could not complete: Insufficient disk space'), /disk space/);
  assert.match(say('  ERROR: Remote delivery failed: Source changed after it was copied'), /original file changed/);
  assert.match(say('Unsupported HDR mode: HDR10 mode requires a 10-bit HDR10/PQ source'), /selected HDR mode/);
  assert.strictEqual(explainFailure('  ERROR: The new file is missing picture size.').tip, '');
});

test('a failed check of the packets does not blame the original', () => {
  const reason = explainFailure('  ERROR: Packet validation failed: bad packet');
  assert.doesNotMatch(reason.message, /damaged|original/);
});

test('one error covers every file it fails', () => {
  const log = createFailureLog();
  log.line('  ERROR: Cannot prepare staging: nope');
  log.status('a', 'Failed');
  log.status('b', 'Failed');
  assert.strictEqual(log.get('b').message, log.get('a').message);
});

test('a file name or a failed check does not pick an unrelated reason', () => {
  const say = line => explainFailure(line).message;
  assert.match(say("  ERROR: Could not inspect '/v/Film.HDR.mkv'."), /could not read a file/);
  assert.match(say('  ERROR: Problem in the source file, so it is kept: Non-monotonic timestamps'), /original file seems/);
  assert.match(say("  ERROR: Cannot check available disk space on '/x'"), /could not check/);
  assert.match(say("  ERROR: Cannot inspect output '/media/HDR/Tim's film.mkv': Permission denied"), /Something went wrong/);
  assert.match(say('  ERROR: Cannot prepare local output "/v/Dolby Vision duration/a.mkv": denied'), /temporary working folder/);
  assert.match(say('  ERROR: HDR10+ preservation requires a 10-bit HEVC source, HEVC output'), /10-bit HEVC/);
});
