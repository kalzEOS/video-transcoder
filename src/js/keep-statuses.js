// The backend writes a batch's results into its queue only when the batch ends,
// so a re-fetch during one must not undo the statuses already shown.
function keepBatchStatuses(previous, fetched) {
  const settled = ['encoding', 'done', 'failed', 'skipped', 'cancelled'];
  const shown = new Map(previous.map(item => [item.id, item.status]));
  for (const item of fetched) {
    const status = shown.get(item.id);
    if (settled.includes(String(status).toLowerCase())) item.status = status;
  }
  return fetched;
}

if (typeof module !== 'undefined') module.exports = { keepBatchStatuses };
