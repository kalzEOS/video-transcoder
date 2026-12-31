// Asks before Skip or Cancel throws away work already done. Encoding carries on
// while the question is open.
const STOP_WARNINGS = {
  skip: { title: 'Skip this file?', confirm: 'Skip File',
    body: 'The work done on this file will be thrown away and the next file starts. Its source file is not touched.' },
  cancel: { title: 'Cancel encoding?', confirm: 'Cancel Encoding',
    body: 'The work done on the current file will be thrown away and no more files will be encoded. Finished files are kept.' },
};

function createStopConfirm(show, hide) {
  let pending = null;
  function answer(yes) {
    if (!pending) return;
    const { resolve } = pending;
    pending = null;
    hide();
    resolve(yes);
  }
  return {
    ask(kind) {
      if (pending) return Promise.resolve(false);
      return new Promise(resolve => {
        pending = { kind, resolve };
        show(STOP_WARNINGS[kind]);
      });
    },
    answer,
    // The app has its own question: this one must not sit under it.
    interrupted() { answer(false); },
    // "Skip" meant the file that was encoding when it was asked, not the next.
    fileChanged() { if (pending?.kind === 'skip') answer(false); },
    // True if the batch ran out while Cancel was still being asked about.
    batchEnded() {
      const askedToCancel = pending?.kind === 'cancel';
      answer(false);
      return askedToCancel;
    },
  };
}

if (typeof module !== 'undefined') module.exports = { createStopConfirm };
