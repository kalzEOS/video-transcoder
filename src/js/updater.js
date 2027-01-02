// Checking for a new version, the window that offers it, and the restart.

// Release notes are written in Markdown; the window shows plain text.
function plainNotes(markdown) {
  return markdown
    .replace(/\r/g, '')
    .replace(/^#\s*Changes:\s*\n/i, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*|`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

if (typeof module !== 'undefined') module.exports = { plainNotes };

if (typeof document !== 'undefined') (() => {
  const { invoke } = window.__TAURI__.core;
  const $ = (id) => document.querySelector(id);
  const modal = $('#modal-update');
  const title = $('#update-title');
  const notes = $('#update-notes');
  const state = $('#update-state');
  const later = $('#update-later');
  const yes = $('#update-yes');
  const checkNow = $('#btn-check-updates');
  const status = $('#update-check-status');

  let version = '';
  let stage = 'offer'; // 'offer', 'installing' or 'installed'
  let returnFocus = null;

  function open() {
    if (modal.classList.contains('visible')) return;
    returnFocus = document.activeElement;
    modal.classList.add('visible');
    (yes.hidden ? later : yes).focus();
  }

  function close() {
    modal.classList.remove('visible');
    returnFocus?.focus?.();
  }

  function showInstalled() {
    stage = 'installed';
    title.textContent = 'Update installed';
    notes.hidden = true;
    state.textContent = 'Restart the app to use the new version.';
    invoke('get_queue').then((queue) => {
      if (queue.length && stage === 'installed') state.textContent += ' The files in your list will be cleared.';
    }).catch(console.warn);
    yes.hidden = false;
    yes.disabled = false;
    later.disabled = false;
    yes.textContent = 'Restart now';
    later.textContent = 'Later';
  }

  function showOffer(found) {
    version = found.version;
    stage = 'offer';
    title.textContent = `Version ${found.version} is available`;
    notes.textContent = plainNotes(found.notes);
    notes.hidden = !notes.textContent;
    state.textContent = found.blocked || '';
    yes.hidden = !!found.blocked;
    yes.disabled = false;
    later.disabled = false;
    yes.textContent = 'Update';
    later.textContent = found.blocked ? 'Close' : 'Not now';
  }

  async function install() {
    stage = 'installing';
    yes.disabled = true;
    later.textContent = 'Cancel';
    state.textContent = 'Downloading…';
    later.focus();
    try {
      await invoke('install_update', { version });
      showInstalled();
      yes.focus();
    } catch (error) {
      stage = 'offer';
      yes.disabled = false;
      later.disabled = false;
      later.textContent = 'Not now';
      state.textContent = error === 'cancelled' ? '' : String(error);
    }
  }

  async function restart() {
    try {
      await invoke('restart_after_update');
    } catch (error) {
      state.textContent = String(error);
    }
  }

  // Asked for by the button, every answer is shown; at start-up only news is.
  async function check(asked) {
    if (stage === 'installing') return open();
    checkNow.disabled = true;
    if (asked) status.textContent = 'Checking…';
    try {
      const found = await invoke('check_for_update');
      status.textContent = '';
      if (found.status === 'available') {
        showOffer(found);
        open();
      } else if (found.status === 'installed') {
        showInstalled();
        open();
      } else if (asked) {
        status.textContent = found.status === 'notReady'
          ? `Version ${found.version} is out, but its download is not ready yet. Try again later.`
          : 'You have the latest version.';
      }
    } catch (error) {
      console.warn('Update check failed:', error);
      status.textContent = asked ? `Could not check: ${error}` : '';
    } finally {
      checkNow.disabled = false;
    }
  }

  checkNow.addEventListener('click', () => check(true));
  yes.addEventListener('click', () => (stage === 'installed' ? restart() : install()));
  later.addEventListener('click', () => {
    if (stage === 'installing') invoke('cancel_update').catch(console.warn);
    else close();
  });

  window.__TAURI__.event.listen('update-progress', ({ payload }) => {
    if (stage === 'installing') {
      state.textContent = payload < 100 ? `Downloading… ${payload}%` : 'Installing…';
      later.disabled = payload >= 100; // too late to cancel
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!modal.classList.contains('visible')) return;
    // A prompt raised by a running batch lies on top and gets the keyboard.
    const above = [...document.querySelectorAll('.modal-overlay.visible')]
      .some(el => el !== modal && el.id !== 'modal-settings');
    if (above) return;
    // Queue shortcuts must not act on the list behind this window.
    e.stopImmediatePropagation();
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) e.preventDefault();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (stage !== 'installing') close();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const buttons = [yes, later].filter(b => !b.hidden && !b.disabled);
      const next = buttons.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
      buttons[(next + buttons.length) % buttons.length]?.focus();
    }
  }, true);

  invoke('app_version').then((current) => { $('#app-version').textContent = current; }).catch(console.warn);
  invoke('get_config').then((config) => {
    if (config.checkUpdatesOnStartup) check(false);
  }).catch(console.warn);
})();
