// The Settings window, which holds the options that are set once.
(() => {
  const dialog = document.querySelector('#modal-settings');
  const opener = document.querySelector('#btn-settings');
  const done = document.querySelector('#settings-close');
  if (!dialog || !opener || !done) return;

  const focusable = () => [...dialog.querySelectorAll('button, input, select, [tabindex="0"]')]
    .filter(el => !el.disabled && el.offsetParent !== null);
  // Prompts raised by a running batch open on top and get the keyboard first.
  const promptOpen = () => [...document.querySelectorAll('.modal-overlay.visible')].some(el => el !== dialog);

  function close() {
    dialog.classList.remove('visible');
    opener.focus();
  }

  opener.addEventListener('click', () => {
    dialog.classList.add('visible');
    focusable()[0]?.focus();
  });
  done.addEventListener('click', close);
  dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) close(); });

  document.addEventListener('keydown', (e) => {
    if (!dialog.classList.contains('visible') || promptOpen()) return;
    // Queue shortcuts must not act on the list behind this window.
    e.stopImmediatePropagation();
    // Reloading the page would lose the file list.
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) e.preventDefault();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const items = focusable();
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    } else if ((e.ctrlKey || e.metaKey) && ['a', 'v'].includes(e.key) && e.target.tagName !== 'INPUT') {
      e.preventDefault();
    }
  }, true);
})();
