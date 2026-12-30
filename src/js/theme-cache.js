// Settings load after the page is first drawn. This repaints the last used
// theme's colours straight away, so the default theme does not flash by.
(() => {
  const KEY = 'themeStyle';

  /** Remembers the colours currently set on the page. */
  function save(storage = localStorage, root = document.documentElement) {
    try { storage.setItem(KEY, root.style.cssText); } catch { /* only a cache */ }
  }

  function restore(storage = localStorage, root = document.documentElement) {
    try {
      const style = storage.getItem(KEY);
      if (style) root.style.cssText = style;
    } catch { /* only a cache */ }
  }

  if (typeof module !== 'undefined') module.exports = { save, restore };
  if (typeof document === 'undefined') return;
  window.themeCache = { save };
  restore();
})();
