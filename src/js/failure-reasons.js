// Why a file failed, in plain English. The log keeps the technical wording.

// First match wins: the cause comes before what it happened during.
// [pattern, message, tip]
const KEEP_TIP = 'To convert it anyway, turn off "Delete source" and "Replace source". The original then stays.';
const FAILURES = [
  [/Problem in the source file/i, 'The original file seems to be damaged, so it was kept.'],
  [/Could not inspect/i, 'The app could not read a file in order to check it.'],
  [/Cannot check available disk space/i, 'The app could not check how much free space the drive has.',
    'Try saving to a different drive.'],
  [/Cannot prepare (staging|local output)/i, 'The app could not create its temporary working folder.',
    'Check that your drives have free space.'],
  [/not tagged as PQ/i, 'This video carries HDR10+ information but is not marked as HDR.',
    'Choose SDR as the HDR mode.'],
  [/HDR10\+ preservation requires|requires HEVC output/i,
    'HDR10+ can only be kept from 10-bit HEVC video, saved as HEVC in MKV or MP4.',
    'Use HEVC with Compatibility mode off, or choose SDR as the HDR mode.'],
  [/Insufficient disk space|No space left/i, 'There is not enough free disk space.',
    'Free some space on the drive you are saving to.'],
  [/Source changed/i, 'The original file changed while it was being converted.',
    'Try again once nothing else is writing to it.'],
  [/Cannot inspect source/i, 'The app could not read the original file.', 'Check that it is still there.'],
  [/Delivery cancelled/i, 'Saving the new file was cancelled.'],
  [/Compatibility mode cannot/i, 'Compatibility mode cannot keep the picture quality of this video.',
    'Turn off Compatibility mode and try again.'],
  [/Unsupported source pixel layout/i, 'This video uses a color format the app cannot convert safely.'],
  [/source bit depth/i, 'The app cannot tell how much color detail this video has, so it did not risk reducing it.'],
  [/missing the "(.+)" tag/i, m => `The new file would have lost some information stored in the original (the "${m[1]}" tag).`,
    KEEP_TIP],
  [/new file is missing (the cover art|the details written on the cover art|the title of .+?)(?:\.|$)/i, m => `The new file would have lost ${m[1]}.`, KEEP_TIP],
  [/new file is missing (.+?)(?:\.|$)/i, m => `The new file would have lost ${m[1]}.`],
  [/MP4 cannot|to MP4 timed text/i, 'MP4 cannot hold everything in this file, such as some subtitles or fonts.',
    'If Compatibility mode is on, turn it off.'],
  [/Dolby Vision/i, 'This is a Dolby Vision video that cannot be converted without ruining its colors.'],
  [/MP4Box|packaging tool/i, 'A helper tool needed to keep HDR10+ is missing or not working.',
    'Choose HDR10 as the HDR mode to convert without it.'],
  [/HDR10\+? mode (requires|needs)/i,
    'The selected HDR mode does not suit this video or these settings.', 'Set HDR mode to Auto.'],
  [/HDR10\+/i, 'The HDR10+ picture information could not be kept.',
    'Choose HDR10 as the HDR mode to convert without it.'],
  [/HDR/i, 'The HDR colors of this video could not be kept correctly.'],
  [/libsvtav1/i, 'Your FFmpeg cannot make AV1 video.', 'Choose HEVC or H.264.'],
  [/refers to the source video/i, 'The new file would have overwritten the original.', 'Save to a different folder.'],
  [/Destination changed/i, 'Another program changed the destination file during the conversion.', 'Try again.'],
  [/output folder|Cannot prepare|Remote delivery/i, 'The app could not save the new file to the place you chose.',
    'Check that the folder exists and that you can save files there.'],
  [/could not be decoded/i, 'Parts of this video are damaged and could not be read.'],
  [/Packet validation failed/i, 'A check of the video found parts it could not read, so the new file was not used.',
    'The log says what was different.'],
  [/duration|timeline|packet count|chroma|Bit-depth|dimensions|classification|timestamps|streams changed|disposition|static HDR/i,
    'The new file did not match the original closely enough, so it was not used.',
    'The log says what was different.'],
  [/ffmpeg exited|encoder also failed|Pass \d failed|encode failed|encoder failure|no progress|Remux failed/i,
    'The video converter stopped with an error. The file may be damaged, or your graphics card may not handle it.',
    'Try turning off Hardware Decoding in Settings.'],
];

function explainFailure(line) {
  const detail = String(line || '').replace(/^\s*(ERROR:\s*)?/, '').trim();
  // A folder or file name in quotes must not pick the reason. Greedy, so an
  // apostrophe inside the path does not end it early.
  const said = detail.replace(/(['"])(?:\/|\.{1,2}[\\/]|[A-Za-z]:\\|\\\\).*\1(?=$|[\s:;,.)])/g, '');
  for (const [pattern, message, tip = ''] of FAILURES) {
    const match = said.match(pattern);
    if (match) return { message: typeof message === 'function' ? message(match) : message, tip, detail: '' };
  }
  // Nothing friendlier to say: show what the app reported.
  return { message: 'Something went wrong while converting this file.', tip: '', detail };
}

// Remembers the last error logged for the file that is being converted.
function createFailureLog() {
  const reasons = new Map();
  let lastError = '';
  return {
    line(text) {
      if (/^\s*(ERROR:|Unsupported HDR mode:)/.test(text)) lastError = text;
      // Saying no to the software encoder logs no error of its own.
      else if (!lastError && /Stopping batch due to encoder failure/.test(text)) lastError = text;
    },
    nextFile() { lastError = ''; },
    status(id, status) {
      const state = String(status).toLowerCase();
      if (state === 'failed') reasons.set(id, explainFailure(lastError));
      else reasons.delete(id);
      // One error can fail several files in a row, so it is kept while they fail.
      if (state !== 'failed') lastError = '';
    },
    get(id) { return reasons.get(id); },
  };
}

// Adds or removes the "Why?" button on a row's filename cell.
function markFailure(cell, reason, open) {
  const clicked = event => { event.stopPropagation(); open(); };
  const button = cell.querySelector('.why-button');
  if (!reason) return button?.remove();
  // A row can be reused for another file, so the click is set every time.
  if (button) return void (button.onclick = clicked);
  const why = document.createElement('button');
  why.type = 'button';
  why.className = 'why-button';
  why.textContent = '\u26A0 Failed \u00B7 Why?';
  why.onclick = clicked;
  // First, so the file name stays the cell's last part.
  cell.prepend(why);
}

if (typeof module !== 'undefined') module.exports = { explainFailure, createFailureLog };
