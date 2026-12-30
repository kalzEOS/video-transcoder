// Testing the encoders takes a moment at start-up. The last result is used to
// draw the video settings until the new one arrives, so rows do not jump.
(() => {
  const KEY = 'videoEncoders';

  function save(encoders, storage = localStorage) {
    try { storage.setItem(KEY, JSON.stringify(encoders)); } catch { /* only a cache */ }
  }

  function load(storage = localStorage) {
    try {
      const encoders = JSON.parse(storage.getItem(KEY));
      return Array.isArray(encoders) ? encoders : [];
    } catch { return []; }
  }

  if (typeof module !== 'undefined') module.exports = { save, load };
  if (typeof window !== 'undefined') window.encoderCache = { save, load };
})();
