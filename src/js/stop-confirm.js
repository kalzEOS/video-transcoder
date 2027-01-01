// Asks before Skip or Cancel throws away work already done. Encoding carries on
// while the question is open.
const STOP_WARNINGS = {
  skip: { title: 'Skip this file?', confirm: 'Skip File',
    body: 'The work done on this file will be thrown away and the next file starts. Its source file is not touched.' },
  cancel: { title: 'Cancel encoding?', confirm: 'Cancel Encoding',
    body: 'The work done on the current file will be thrown away and no more files will be encoded. Finished files are kept.' },
  skipSelected: ({ count, current, copying }) => ({
    title: count === 1 ? 'Skip the ticked file?' : `Skip ${count} ticked files?`,
    confirm: 'Skip Selected',
    body: (current ? 'The work done on the current file will be thrown away. ' : copying ? 'A ticked file that is being copied is dropped. '
        : 'The file being converted carries on. ')
      + 'Skipped files are not converted, and their source files are not touched.' }),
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
    ask(kind, detail) {
      if (pending) return Promise.resolve(false);
      return new Promise(resolve => {
        pending = { kind, detail, resolve };
        const warning = STOP_WARNINGS[kind];
        show(typeof warning === 'function' ? warning(detail) : warning);
      });
    },
    answer,
    // The app has its own question: this one must not sit under it.
    interrupted() { answer(false); },
    // A question that would discard the current file is about that file only.
    fileChanged() { if (pending?.kind === 'skip' || pending?.detail?.current) answer(false); },
    // A ticked file has started, so "the current file carries on" is no longer true.
    encoding(id) { if (pending?.detail?.ids?.includes(id)) answer(false); },
    // True if the batch ran out while Cancel was still being asked about.
    batchEnded() {
      const askedToCancel = pending?.kind === 'cancel';
      answer(false);
      return askedToCancel;
    },
  };
}

if (typeof module !== 'undefined') module.exports = { createStopConfirm };
