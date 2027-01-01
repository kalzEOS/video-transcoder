// What Start and Skip say and act on, given the ticked rows. `run` describes the
// batch under way: whether it holds only chosen files, their ids, and whether it
// is paused with one file over and the next not started.
function batchButtons(queue, ticked, run = null) {
  const status = item => String(item.status || 'pending').toLowerCase();
  const rows = [...ticked].sort((a, b) => a - b).map(i => queue[i]).filter(Boolean);
  const ready = (rows.length ? rows : queue).filter(item => status(item) === 'pending');
  const skippable = rows.filter(item => ['pending', 'probing', 'encoding'].includes(status(item))
    && (!run?.only || run.ids.has(item.id)));
  return {
    startCount: ready.length,
    // Start selected would leave a file behind that is not analyzed yet.
    reading: rows.some(item => status(item) === 'probing'),
    startOnly: rows.length ? ready.map(item => item.id) : null,
    startLabel: rows.length ? `Start selected (${ready.length})`
      : ready.length ? `Start all (${ready.length})` : 'Start',
    skipIds: rows.length ? skippable.map(item => item.id) : null,
    skipLabel: rows.length ? `Skip selected (${skippable.length})` : 'Skip current',
    canSkip: rows.length ? skippable.length > 0 : !run?.between,
  };
}

// What a waiting file will do: "Queued" if the run will reach it without another
// click, otherwise "Ready". A file added during a run of all files joins it,
// unless the run was cancelled or had a failure, or it cannot take the chosen
// settings (`run.canTake`).
function waitingLabels(queue, run = null) {
  const pending = item => String(item.status || 'pending').toLowerCase() === 'pending';
  const joins = run && !run.only && !run.cancelled && !queue.some(item =>
    run.ids.has(item.id) && String(item.status).toLowerCase() === 'failed');
  return queue.map(item => !pending(item) ? null
    : run && !run.cancelled && (run.ids.has(item.id) || (joins && (run.canTake?.(item) ?? true))) ? 'Queued' : 'Ready');
}

// The files whose formats decide which settings are offered: those of the run
// under way, otherwise the ticked ones, or all of them when nothing is ticked.
function filesToJudge(queue, ticked, runIds = null) {
  if (runIds) return queue.filter(item => runIds.has(item.id));
  return ticked.size ? queue.filter((_, i) => ticked.has(i)) : queue;
}

if (typeof module !== 'undefined') module.exports = { batchButtons, waitingLabels, filesToJudge };
