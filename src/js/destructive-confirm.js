// Asks before a run that removes originals. Only an automatic continuation of
// the same, already confirmed choice goes ahead without asking again.
function destructiveWarning(deleteSource, replaceSource) {
  if (replaceSource) {
    return { title: 'Replace Source Files',
      body: '"Replace source" is selected. Your original files will be permanently replaced by the new ones after each successful encode. Continue?' };
  }
  if (deleteSource) {
    return { title: 'Delete Source Files',
      body: '"Delete source" is enabled. Source files will be permanently deleted after each successful encode. Continue?' };
  }
  return null;
}

function createDestructiveGate() {
  let confirmed = null;
  return async function allow({ deleteSource, replaceSource, autoContinue }, ask) {
    const warning = destructiveWarning(deleteSource, replaceSource);
    if (!warning) return true;
    if (autoContinue && confirmed === warning.title) return true;
    if (!await ask(warning)) return false;
    confirmed = warning.title;
    return true;
  };
}

if (typeof module !== 'undefined') module.exports = { createDestructiveGate };
