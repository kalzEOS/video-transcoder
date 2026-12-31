// Shared column sizing for the queue header and every body row.
// The colgroup is the single source of truth; rerendering tbody cannot reset it.
(() => {
  const STORAGE_KEY = 'histv.queueColumnWidths.v3';
  // A file name width of 0 means: all the room the other columns leave.
  const DEFAULTS = [36, 0, 90, 190, 115, 90, 110, 130, 130];
  const MINIMUMS = [36, 120, 70, 90, 90, 70, 90, 90, 90];
  const NAME_FLOOR = 220;

  function normalizeWidths(widths) {
    return widths.map((width, i) => (i === 1 && width === 0 ? 0 : Math.max(MINIMUMS[i], Math.round(width))));
  }

  function totalWidth(widths) {
    return widths.reduce((sum, width) => sum + width, 0);
  }

  // What to show in a box this wide. Only an unchosen name column gives or takes.
  function shownWidths(widths, available) {
    if (widths[1] !== 0) return widths;
    const shown = widths.slice();
    shown[1] = Math.max(NAME_FLOOR, available - totalWidth(widths));
    return shown;
  }

  function readWidths(count, storage = localStorage) {
    try {
      const saved = JSON.parse(storage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(saved) && saved.length === count && saved.every(Number.isFinite)) {
        return normalizeWidths(saved);
      }
    } catch (_) { /* invalid saved layout: use defaults */ }
    return DEFAULTS.slice(0, count);
  }

  // The width that shows the longest thing in a column in full.
  function contentWidth(table, index, handle) {
    const range = document.createRange();
    let widest = 0;
    for (const row of table.rows) {
      const cell = row.cells[index];
      if (!cell) continue;
      range.selectNodeContents(cell);
      // The header's resize handle sits at its edge and is not content.
      if (handle.parentNode === cell) range.setEndBefore(handle);
      const button = cell.querySelector('.why-button');
      if (button === cell.firstChild && button) range.setStartAfter(button);
      else if (button) range.setEndBefore(button);
      const style = getComputedStyle(cell);
      widest = Math.max(widest, range.getBoundingClientRect().width
        + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight));
    }
    return Math.max(MINIMUMS[index], Math.ceil(widest) + 2);
  }

  function setupQueueColumnResize(table, container) {
    if (!table || !container) return;
    const cols = [...table.querySelectorAll('colgroup col')];
    const headers = [...table.querySelectorAll('thead th')];
    if (!cols.length || cols.length !== headers.length) return;
    const widths = readWidths(cols.length);

    const setTableWidth = () => {
      table.style.width = `${cols.reduce((sum, col) => sum + parseFloat(col.style.width), 0)}px`;
    };
    const layout = () => {
      shownWidths(widths, container.clientWidth).forEach((width, i) => { cols[i].style.width = `${width}px`; });
      setTableWidth();
    };
    // Changes one column and leaves the rest where they are on screen.
    const resize = (index, width) => {
      widths[index] = Math.max(MINIMUMS[index], Math.round(width));
      cols[index].style.width = `${widths[index]}px`;
      setTableWidth();
    };
    const save = () => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(widths)); } catch (_) { /* optional */ }
    };
    layout();
    // A scrollbar changes the box's height, so only a new width lays out again.
    let laidOut = container.clientWidth;
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => {
        if (container.clientWidth === laidOut) return;
        laidOut = container.clientWidth;
        layout();
      }).observe(container);
    }

    headers.forEach((header, index) => {
      if (index === 0) return; // selection column remains fixed
      const handle = document.createElement('div');
      handle.className = 'col-resize-handle';
      handle.setAttribute('role', 'separator');
      handle.setAttribute('aria-orientation', 'vertical');
      handle.setAttribute('aria-label', `Resize ${header.textContent.trim()} column`);
      header.appendChild(handle);
      handle.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = parseFloat(cols[index].style.width);
        handle.classList.add('active');
        document.body.classList.add('dragging');
        const onMove = (moveEvent) => resize(index, startWidth + moveEvent.clientX - startX);
        const onUp = () => {
          handle.classList.remove('active');
          document.body.classList.remove('dragging');
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          save();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
      handle.addEventListener('dblclick', (event) => {
        event.preventDefault();
        event.stopPropagation();
        resize(index, contentWidth(table, index, handle));
        save();
      });
    });
  }

  globalThis.setupQueueColumnResize = setupQueueColumnResize;
  if (typeof module !== 'undefined') module.exports = { shownWidths, MINIMUMS, normalizeWidths, totalWidth, readWidths };
})();
