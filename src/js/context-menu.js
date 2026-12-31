// Which right-click menu items show, and which files they act on.

const FINISHED = ['done', 'failed', 'skipped', 'cancelled'];
const statusOf = item => String(item.status || '').toLowerCase();

// A ticked row speaks for all the ticked rows. Any other row speaks only for
// itself, and empty space (-1) for whatever is ticked. Ticks never change.
function menuTargets(queue, ticked, row) {
  const rows = row >= 0 && !ticked.has(row) ? [row] : [...ticked].sort((a, b) => a - b);
  return rows.filter(i => queue[i]).map(i => queue[i]);
}

function menuView(queue, targets) {
  const one = targets.length === 1;
  const mkv = targets.some(i => /\.mkv$/i.test(i.fullPath || i.fileName || ''));
  return {
    header: one ? targets[0].fileName : targets.length ? `${targets.length} ticked files` : '',
    show: {
      'ctx-open-source': one,
      'ctx-reveal-source': one,
      'ctx-requeue-selected': targets.some(i => FINISHED.includes(statusOf(i))),
      'ctx-remove-selected': targets.length > 0,
      'ctx-repair-tags': mkv,
      'ctx-deep-repair': mkv,
      'ctx-requeue-all': queue.some(i => FINISHED.includes(statusOf(i))),
      'ctx-clear-completed': queue.some(i => statusOf(i) === 'done'),
      // With the whole list targeted, Remove from list already does this.
      'ctx-clear-all': targets.length < queue.length,
    },
  };
}

// Where the menu goes so that all of it is inside the window: below and right of
// the pointer, else above it or pushed left.
function menuPosition(x, y, width, height, windowWidth, windowHeight, gap = 4) {
  const left = Math.max(gap, Math.min(x, windowWidth - width - gap));
  let top = y;
  if (y + height + gap > windowHeight) top = y - height >= gap ? y - height : windowHeight - height - gap;
  return { left, top: Math.max(gap, top) };
}

if (typeof module !== 'undefined') module.exports = { menuTargets, menuView, menuPosition };
