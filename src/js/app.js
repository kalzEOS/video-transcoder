    // ═══════════════════════════════════════════════════════════════
    //  HISTV Tauri Frontend - app.js
    // ═══════════════════════════════════════════════════════════════
    const { invoke } = window.__TAURI__.core;
    const { listen, emit } = window.__TAURI__.event;

    // Dialog helper - wraps the Tauri v2 dialog plugin.
    // With withGlobalTauri: true, plugins may expose their API on a global,
    // or we can invoke the plugin command directly.
    async function dialogOpen(opts) {
      try {
        if (window.__TAURI_PLUGIN_DIALOG__ && window.__TAURI_PLUGIN_DIALOG__.open) {
          return await window.__TAURI_PLUGIN_DIALOG__.open(opts);
        }
      } catch (_) { /* fall through */ }
      return invoke('plugin:dialog|open', opts);
    }

    // ── State ──────────────────────────────────────────────────────
	let queueData = [];                // mirrors backend queue
    let videoEncoders = window.encoderCache?.load() ?? []; // EncoderInfo[]
	let batchWasCancelled = false;     // check if batch was user-cancelled
    let skipPostAction = false;        // cancelling was still being asked about
    let batchHadFailures = false;
    let themes = [];                   // Theme[]
    const failureLog = createFailureLog();
    let selectedRows = new Set();      // indices of selected rows
    let batchRunning = false;
    let batchStarting = false;
let startAsking = false;           // a start is still waiting on its questions
let batchPaused = false;
let fileOver = false;              // the last file has ended, the next not begun
    let copying = false;               // network files are being copied in
    let batchNumber = 0;               // tells a waiting handler that another batch began
    const intake = createPendingWork();
    let pendingOnly = null;            // chosen files of the start being prepared
    let pendingWhole = false;          // those files are a follow-on of "Start all"
    let batchOnly = null;              // chosen files of the last batch, null for all
    let batchIds = new Set();          // the files that batch holds
    const buttons = () => batchButtons(queueData, selectedRows,
      batchRunning
        ? { only: batchOnly !== null, ids: batchIds, between: batchPaused && fileOver } : null);
    // The list must not change while a batch runs or is being set up.
    const listLocked = () => batchRunning || batchStarting;
    let encoderDetectionDone = false;
    let saveDebounce = null;
    let queueRefreshDebounce = null;   // coalesces rapid queue fetch+render cycles
    let targetBitrateDebounce = null;  // coalesces rapid refreshTargetBitrates calls
    let batchCurrentFile = 0;          // current file index in batch (1-based)
    let batchTotalFiles = 0;           // total files in batch
    let currentEncodingIndex = -1;     // queue index of the currently-encoding row
	let currentEncodeProgress = '';    // store the file progress as a global value
    let fileEncodeStart = 0;           // wall-clock timestamp when current file started
    const defaultTitle = document.title;

    // ── DOM refs ───────────────────────────────────────────────────
    const $ = (s) => document.querySelector(s);

    const queueBody       = $('#queue-body');
    const dropOverlay     = $('#drop-overlay');
    const numBitrate      = $('#num-bitrate');
    const peakToggle      = $('#peak-toggle');
    const numQpI          = $('#num-qp-i');
    const numQpP          = $('#num-qp-p');
    const numCrf          = $('#num-crf');
    const rowQp           = $('#row-qp');
    const rowCrf          = $('#row-crf');
    const rowRcMode       = $('#row-rc-mode');
    const rcToggle        = $('#rc-toggle');
    const selHdrMode      = $('#sel-hdr-mode');
    const chkPrecision    = $('#chk-precision');
    const chkHardwareDecoding = $('#chk-hardware-decoding');
    const hdrModeNote = $('#hdr-mode-note');
    const compatHdr = createCompatHdrMemory();
    const destructiveGate = createDestructiveGate();
    const customCommandGate = createCustomCommandGate();
    let av1BeforeCompat = false; // Restored when Compatibility is switched off.
    const numThreads      = $('#num-threads');
    const selGpu          = $('#sel-gpu');
    const chkLowPriority  = $('#chk-low-priority');
    const selTheme        = $('#sel-theme');
    const txtOutputFolder = $('#txt-output-folder');
    const radioOutputMode = document.querySelectorAll('input[name="output-mode"]');
    const chkOverwrite    = $('#chk-overwrite');
    const chkDeleteSource = $('#chk-delete-source');
    const chkSaveLog      = $('#chk-save-log');
    const chkToast        = $('#chk-toast');
    const chkAutoClear    = $('#chk-auto-clear');
    const chkCheckUpdates = $('#chk-check-updates');
    const chkForceLocal   = $('#chk-force-local');
    const selTempLocation = $('#sel-temp-location');
    const txtCustomTemp = $('#txt-custom-temp');
    const rowCustomTemp = $('#row-custom-temp');
    const btnCustomTemp = $('#btn-custom-temp');
    const selPostAction   = $('#sel-post-action');
    const txtCustomCmd    = $('#txt-custom-command');
    const numCountdown    = $('#num-countdown');
    const rowCustomCmd    = $('#row-custom-command');
    const jobStatus       = $('#job-status');
    const statusCmd       = $('#job-cmd');
    const progressBar     = $('#progress-bar');
    const batchProgressBar = $('#batch-progress-bar');
    const btnStart        = $('#btn-start');
    const actionReason    = $('#action-reason');
    const queueSummary    = $('#queue-summary');
    const btnCancelCur    = $('#btn-cancel-current');
    const btnCancelAll    = $('#btn-cancel-all');
    const btnPause        = $('#btn-pause');
    const rowCountdown    = $('#row-countdown');
    const bottomPanelBody = $('#bottom-panel-body');
    const bottomPanelToggle = $('#bottom-panel-toggle');
    const bottomPanelArrow  = $('#bottom-panel-arrow');
    const logContent      = $('#log-content');
    const jobFile         = $('#job-file');
    const jobProgressText = $('#job-progress-text');
    const contextMenu     = $('#context-menu');
	const encoderSummary  = $('#encoder-summary');
    const chkPreserveAv1  = $('#chk-preserve-av1');
    const chkCompat       = $('#chk-compat');
    const progressBarContainer = $('#progress-bar-container');
    const batchProgressBarContainer = $('#batch-progress-bar-container');
    const liveStatus      = $('#live-status');

    // Status icons - done/failed/cancelled colours are updated by applyTheme
    let STATUS_ICONS = {
      pending: '',
      probing: '<svg aria-hidden="true" class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10" stroke-dasharray="31.4 31.4" stroke-linecap="round"/></svg>',
      encoding: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>',
      done: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2.5"><path d="M5 13l4 4L19 7"/></svg>',
      failed: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#f87171" stroke-width="2.5"><path d="M6 6l12 12M18 6L6 18"/></svg>',
      skipped: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 5l14 7-14 7V5z"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
      cancelled: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="#fb923c" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
	};
	
	// Flatpak mode restrictions removed — with --filesystem=host, all
	// features (drag-and-drop, clipboard paste, custom output folder)
	// work identically to the native build.

    // ═══════════════════════════════════════════════════════════════
    //  INITIALISATION
    // ═══════════════════════════════════════════════════════════════
    document.addEventListener('DOMContentLoaded', async () => {
      const savedConfig = await loadConfig();
      updateHdrModeNote();
      await loadThemes(savedConfig);
      setupSplitter();
      setupQueueButtons();
      setupSettingsListeners();
      setupProfiles();
      setupBottomPanel();
      setupLogFilters();
      setupContextMenu();
      setupDragAndDrop();
      setupClipboardPaste();
      setupKeyboardShortcuts();
      setupDragReorder();
      setupQueueColumnResize($('#queue-table'), $('#queue-container'));
      setupTooltips();
      setupModalButtons();
      setupBottomButtons();
      listenTauriEvents();
      setupCloseProtection();

      // Draw for the encoders found last time; detection corrects this if needed.
      if (videoEncoders.length) {
        updateRcModeVisibility();
        updateEncoderSummary();
      }

      // Saved settings are all in place: show them without animating into them.
      const app = $('#app');
      void app.offsetHeight;
      app.classList.remove('starting');

      // In case encoder detection completed before listeners were ready
      const alreadyDone = await invoke('get_encoder_detection_status');
      if (alreadyDone) {
        try {
          const [ve] = await invoke('get_detected_encoders');
          videoEncoders = ve;
          window.encoderCache?.save(ve);
          updateEncoderSummary();
          encoderDetectionDone = true;
          if (chkPrecision.checked) applyPrecisionMode();
          updateRcModeVisibility();
          updateBatchButtons();
        } catch (e) {
          console.warn('Encoder fetch error:', e);
        }
      } else {
        // In case ffmpeg-missing fired before listeners were ready
        const ffmpegMissing = await invoke('get_ffmpeg_missing_status');
        if (ffmpegMissing) {
          encoderSummary.textContent = 'ffmpeg not found';
          const modal = document.querySelector('#modal-ffmpeg-missing');
          modal.classList.add('visible');
          trapFocusInModal(modal);

          document.querySelector('#ffmpeg-dl-yes').onclick = async () => {
            releaseFocusTrap(modal);
            modal.classList.remove('visible');
            encoderSummary.textContent = 'Downloading ffmpeg...';
            try {
              await invoke('download_ffmpeg');
            } catch (e) {
              encoderSummary.textContent = 'Download failed: ' + e;
              const body = document.querySelector('#ffmpeg-missing-body');
              body.textContent = 'Download failed: ' + e + '. You can install ffmpeg manually and restart the app.';
              modal.classList.add('visible');
            }
          };

          document.querySelector('#ffmpeg-dl-no').onclick = () => {
            releaseFocusTrap(modal);
            modal.classList.remove('visible');
            encoderSummary.textContent = 'ffmpeg not found - install ffmpeg and restart';
          };
        }
      }
    });

    // ── Load persisted config from backend ─────────────────────────
    async function loadConfig() {
      try {
        const cfg = await invoke('get_config');
        numBitrate.value = cfg.targetBitrate || 4;
        setPeakMultiplier(cfg.peakMultiplier || 1.5);
        numQpI.value = cfg.qpI ?? 20;
        numQpP.value = cfg.qpP ?? 22;
        numCrf.value = cfg.crf ?? 20;
        // Preserve the user's previous explicit choice when migrating the
        // two-checkbox configuration. New installations default to Auto.
        selHdrMode.value = cfg.hdrMode || (cfg.preserveHdr10plus ? 'hdr10plus'
          : cfg.preserveHdr === false ? 'sdr' : 'auto');
        chkPrecision.checked = cfg.precisionMode || false;
        chkHardwareDecoding.checked = cfg.hardwareDecoding || false;
        const cards = await invoke('list_gpus');
        for (const card of cards) selGpu.add(new Option(card.name, card.id));
        selGpu.value = cards.some(card => card.id === cfg.gpu) ? cfg.gpu : '';
        $('#row-gpu').classList.toggle('hidden', cards.length < 2);
		chkPreserveAv1.checked = cfg.preserveAv1 || false;
        chkCompat.checked = cfg.compatibilityMode || false;
        // Compat wins on load; a saved AV1 choice returns when it is turned off.
        if (chkCompat.checked) {
          av1BeforeCompat = chkPreserveAv1.checked;
          chkPreserveAv1.checked = false;
          // The earlier choice is not saved, so fall back to Auto.
          selHdrMode.value = compatHdr.apply('auto', true);
        }
        updateHdrModeNote();
        numThreads.value = cfg.threads ?? 0;
        chkLowPriority.checked = cfg.lowPriority || false;
        txtOutputFolder.value = cfg.outputFolder || 'output';
        setOutputMode(cfg.outputMode || 'folder');
        chkOverwrite.checked = cfg.overwrite || false;
        chkDeleteSource.checked = cfg.deleteSource || false;
        chkSaveLog.checked = cfg.saveLog || false;
        chkToast.checked = cfg.showToast || false;
        chkAutoClear.checked = cfg.autoClearCompleted || false;
        chkCheckUpdates.checked = cfg.checkUpdatesOnStartup || false;
        chkForceLocal.checked = cfg.forceLocal || false;
        selTempLocation.value = cfg.tempFilesLocation || 'automatic';
        txtCustomTemp.value = cfg.customTempDirectory || '';
        rowCustomTemp.hidden = selTempLocation.value !== 'custom';
        const post = customCommandGate.load(cfg);
        selPostAction.value = post.postAction;
        if (post.held) appendLog('[post-batch] Custom commands now really run. Pick "Custom Command" again if you want yours.');
        toggleCustomCommand();
        txtCustomCmd.value = cfg.customCommand || '';
        numCountdown.value = cfg.postCountdown || 0;
        if (cfg.logDrawerOpen) {
          bottomPanelBody.classList.add('open');
          bottomPanelArrow.textContent = '\u25BC';
        }
        // Restore rate control mode
        const rcMode = cfg.rateControlMode || 'QP';
        setRateControlMode(rcMode);
        return cfg;
      } catch (e) {
        console.warn('Could not load config:', e);
        return null;
      }
    }

    // ── Persist config (debounced) ─────────────────────────────────
    function scheduleConfigSave() {
      if (saveDebounce) clearTimeout(saveDebounce);
      saveDebounce = setTimeout(async () => {
        try {
          await invoke('save_config', {
            config: {
              theme: selTheme.value || 'Default Dark',
              outputFolder: txtOutputFolder.value,
              outputMode: getOutputMode(),
              outputContainer: 'auto',
              overwrite: chkOverwrite.checked,
              deleteSource: chkDeleteSource.checked,
              saveLog: chkSaveLog.checked,
              showToast: chkToast.checked,
              autoClearCompleted: chkAutoClear.checked,
              checkUpdatesOnStartup: chkCheckUpdates.checked,
              forceLocal: chkForceLocal.checked,
              tempFilesLocation: selTempLocation.value,
              customTempDirectory: txtCustomTemp.value,
              postAction: selPostAction.value,
              postCountdown: parseInt(numCountdown.value, 10) || 0,
              customCommand: txtCustomCmd.value,
              customCommandReady: customCommandGate.isReady(),
              gpu: selGpu.value,
              targetBitrate: parseInt(numBitrate.value, 10) || 4,
              peakMultiplier: getCurrentPeakMultiplier(),
              qpI: parseInt(numQpI.value, 10) || 20,
              qpP: parseInt(numQpP.value, 10) || 22,
              crf: parseInt(numCrf.value, 10) || 20,
              rateControlMode: getCurrentRcMode(),
              hdrMode: selHdrMode.value,
              hdr: selHdrMode.value !== 'sdr',
              preserveHdr: selHdrMode.value !== 'sdr',
              precisionMode: chkPrecision.checked,
              hardwareDecoding: chkHardwareDecoding.checked,
              preserveHdr10plus: selHdrMode.value === 'hdr10plus',
			  compatibilityMode: chkCompat.checked,
              preserveAv1: chkCompat.checked ? av1BeforeCompat : chkPreserveAv1.checked,
              threads: parseInt(numThreads.value, 10) || 0,
              lowPriority: chkLowPriority.checked,
              logDrawerOpen: bottomPanelBody.classList.contains('open'),
            }
          });
        } catch (e) {
          console.warn('Config save failed:', e);
        }
      }, 600);
    }

    function updateHdrModeNote() {
      const files = filesToJudge(queueData, selectedRows, batchRunning || batchStarting ? batchIds : null);
      const candidates = files.filter(item => item.videoCodec && ['pending', 'probing'].includes((item.status || 'pending').toLowerCase()));
      const availability = hdrModeAvailability(files, chkCompat.checked);
      const plusOption = selHdrMode.querySelector('[value="hdr10plus"]');
      const hdrOption = selHdrMode.querySelector('[value="hdr10"]');
      plusOption.disabled = Boolean(availability.hdr10plusReason);
      hdrOption.disabled = Boolean(availability.hdr10Reason);
      plusOption.title = availability.hdr10plusReason;
      hdrOption.title = availability.hdr10Reason;
      const notes = {
        auto: 'Auto: keep the best supported source HDR format.',
        sdr: 'SDR: tone-map HDR and HLG to BT.709.',
        hdr10: 'HDR10: preserve static HDR without extra metadata passes.',
        hdr10plus: 'HDR10+: preserve dynamic metadata with extra processing.'
      };
      hdrModeNote.textContent = notes[selHdrMode.value] || notes.auto;
      hdrModeNote.classList.toggle('blocked', Boolean(selHdrMode.selectedOptions[0]?.disabled));
      if (selHdrMode.value === 'hdr10plus' && candidates.some(item => !item.hasHdr10plus)) {
        hdrModeNote.textContent += ' A full scan checks for metadata missed by the preview. If none is found, HDR10 is preserved.';
      }
      if (selHdrMode.value === 'hdr10' && hdrOption.disabled) hdrModeNote.textContent = availability.hdr10Reason;
      if (selHdrMode.value === 'hdr10plus' && plusOption.disabled) hdrModeNote.textContent = availability.hdr10plusReason;
    }

    // ═══════════════════════════════════════════════════════════════
    //  THEMING (§3)
    // ═══════════════════════════════════════════════════════════════
    async function loadThemes(savedConfig) {
      try {
        themes = await invoke('get_themes');
        selTheme.innerHTML = '';
        for (const t of [{ name: SYSTEM_THEME }, ...themes]) {
          const opt = document.createElement('option');
          opt.value = t.name;
          opt.textContent = t.name === SYSTEM_THEME ? SYSTEM_LABEL : t.name;
          selTheme.appendChild(opt);
        }
        // Restore saved theme from the config already loaded
        const saved = savedConfig?.theme;
        if (saved === SYSTEM_THEME || themes.some(t => t.name === saved)) {
          selTheme.value = saved;
        } else if (themes.length) {
          selTheme.value = themes[0].name;
        }
        applyTheme(selTheme.value);
      } catch (e) {
        console.warn('Could not load themes:', e);
      }
    }

// ── Theme colour derivation ─────────────────────────────────
    // New themes only need 6 keys: background, surface, text,
    // primary, success, error. Everything else is derived here.
    // Legacy themes with the old keys still work - any explicitly
    // provided key overrides the derived value.

    const darkSystem = window.matchMedia('(prefers-color-scheme: dark)');
    darkSystem.addEventListener('change', () => {
      if (selTheme.value === SYSTEM_THEME) applyTheme(SYSTEM_THEME);
    });

    function applyTheme(name) {
      const wanted = resolveTheme(name, darkSystem.matches);
      const theme = themes.find(t => t.name === wanted);
      if (!theme) return;
      const c = theme.colors;
      const root = document.documentElement;

      // ── Read the 6 core values (with legacy fallbacks) ──
      const bg      = c['background'] || c['base-100'] || '#1E1E1E';
      const surface = c['surface']    || c['base-300'] || '#373737';
      const text    = c['text']       || c['base-content'] || '#DCDCDC';
      const primary = c['primary']    || '#0078D7';
      const success = c['success']    || '#4ade80';
      const error   = c['error']      || '#f87171';

      const light = isLightColor(bg);

      // ── Derive all variables ──
      // Helpers produce values only if the theme didn't explicitly set them.
      // This lets power users override any derived value in their JSON.
      const derived = {};

      // Core
      derived['background']     = bg;
      derived['surface']        = surface;
      derived['text']           = text;
      derived['primary']        = primary;
      derived['success']        = success;
      derived['error']          = error;

      // Surface hierarchy
      derived['surface-dim']    = c['surface-dim']    || blendHex(surface, bg, 0.5);
      derived['surface-bright'] = c['surface-bright'] || shiftBrightness(surface, light ? -0.08 : 0.08);
      derived['text-muted']     = c['text-muted']     || c['secondary'] || hexToRgba(text, 0.65);
      derived['accent']         = c['accent']         || primary;

      // Row tints - muted overlays of semantic colours onto the background
      derived['row-info']       = c['row-info']       || c['info']    || blendHex(primary, bg, 0.15);
      derived['row-done']       = c['row-done']       || overlayOnBg(success, bg, light);
      derived['row-encoding']   = c['row-encoding']   || c['warning'] || shiftBrightness(surface, light ? -0.04 : 0.04);
      derived['row-failed']     = c['row-failed']     || overlayOnBg(error, bg, light);
      derived['row-cancelled']  = c['row-cancelled']  || blendHex(derived['row-failed'], derived['row-encoding'], 0.5);

      // Progress bar
      derived['progress-fill']  = c['progress-fill']  || derived['row-done'];
      derived['progress-bg']    = c['progress-bg']    || derived['row-encoding'];

      // Icon / log colours (bright, full saturation)
      derived['icon-done']      = c['icon-done']      || c['status-done']      || success;
      derived['icon-failed']    = c['icon-failed']    || c['status-failed']    || error;
      derived['icon-cancelled'] = c['icon-cancelled'] || c['status-cancelled'] || '#fb923c';
      derived['log-result']     = c['log-result']     || derived['icon-done'];
      derived['log-warn']       = c['log-warn']       || derived['icon-cancelled'];
      derived['log-error']      = c['log-error']      || derived['icon-failed'];
      derived['log-detect']     = c['log-detect']     || c['status-detect'] || '#a78bfa';
      derived['log-file']       = c['log-file']       || '#7dd3fc';
      derived['log-text']       = c['log-text']       || '#8BC88B';
      derived['log-cmd']        = c['log-cmd']        || (light ? '#6b7280' : '#7a8090');
      derived['text-on-primary'] = c['text-on-primary'] || bestTextOn(primary);

      // ── Apply all to :root (with colour validation) ──
      const isValidCssColor = (v) => {
        if (typeof v !== 'string') return false;
        if (/^#[0-9a-fA-F]{3,8}$/.test(v)) return true;
        if (/^rgba?\(\s*\d/.test(v)) return true;
        return false;
      };
      for (const [key, value] of Object.entries(derived)) {
        if (isValidCssColor(value)) {
          root.style.setProperty(`--${key}`, value);
        }
      }

      // Also apply any extra keys from the theme JSON that we didn't
      // derive (forward-compatibility for future variables).
      for (const [key, value] of Object.entries(c)) {
        if (!(key in derived) && isValidCssColor(value)) {
          root.style.setProperty(`--${key}`, value);
        }
      }

      // Colour-scheme for native form controls
      root.style.colorScheme = light ? 'light' : 'dark';

      // Glass tokens - adapt to theme lightness
      if (light) {
        root.style.setProperty('--glass-bg', 'rgba(255, 255, 255, 0.55)');
        root.style.setProperty('--glass-border', 'rgba(0, 0, 0, 0.08)');
        root.style.setProperty('--glass-input-bg', 'rgba(0, 0, 0, 0.04)');
        root.style.setProperty('--glass-th-bg', 'rgba(255, 255, 255, 0.8)');
        root.style.setProperty('--glass-hover', 'rgba(0, 0, 0, 0.04)');
        root.style.setProperty('--glass-toggle-bg', 'rgba(0, 0, 0, 0.04)');
        root.style.setProperty('--glass-log-bg', 'rgba(20, 20, 20, 0.95)');
        root.style.setProperty('--glass-strip-bg', 'rgba(255, 255, 255, 0.6)');
        root.style.setProperty('--glass-overlay-bg', 'rgba(255, 255, 255, 0.92)');
      } else {
        root.style.setProperty('--glass-bg', 'rgba(40, 40, 40, 0.65)');
        root.style.setProperty('--glass-border', 'rgba(255, 255, 255, 0.06)');
        root.style.setProperty('--glass-input-bg', 'rgba(55, 55, 55, 0.5)');
        root.style.setProperty('--glass-th-bg', 'rgba(55, 55, 55, 0.9)');
        root.style.setProperty('--glass-hover', 'rgba(255, 255, 255, 0.08)');
        root.style.setProperty('--glass-toggle-bg', 'rgba(55, 55, 55, 0.4)');
        root.style.setProperty('--glass-log-bg', 'rgba(8, 8, 8, 0.9)');
        root.style.setProperty('--glass-strip-bg', 'rgba(40, 40, 40, 0.7)');
        root.style.setProperty('--glass-overlay-bg', 'rgba(40, 40, 40, 0.92)');
      }

      // Update SVG status icons with themed colours.
      // Sanitise colour values to prevent attribute injection from malicious themes.
      const safeColour = (c) => String(c).replace(/[^a-zA-Z0-9#(),.\s%]/g, '');
      STATUS_ICONS.done = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="${safeColour(derived['icon-done'])}" stroke-width="2.5"><path d="M5 13l4 4L19 7"/></svg>`;
      STATUS_ICONS.failed = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="${safeColour(derived['icon-failed'])}" stroke-width="2.5"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
      STATUS_ICONS.cancelled = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="${safeColour(derived['icon-cancelled'])}" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
      window.themeCache?.save();
    }

    // ── Colour helper functions ──────────────────────────────────

    // Quick luminance check: returns true if the hex colour is closer
    // to white than black.
    function isLightColor(hex) {
      const c = hex.replace('#', '');
      const r = parseInt(c.substring(0, 2), 16);
      const g = parseInt(c.substring(2, 4), 16);
      const b = parseInt(c.substring(4, 6), 16);
      return (r * 299 + g * 587 + b * 114) / 1000 > 128;
    }

    // Parse hex to [r, g, b]
    function hexToRgb(hex) {
      const c = hex.replace('#', '');
      return [
        parseInt(c.substring(0, 2), 16),
        parseInt(c.substring(2, 4), 16),
        parseInt(c.substring(4, 6), 16),
      ];
    }

    // [r, g, b] to hex
    function rgbToHex(r, g, b) {
      const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
      return '#' + [clamp(r), clamp(g), clamp(b)]
        .map(v => v.toString(16).padStart(2, '0')).join('');
    }

    // Hex to rgba() string
    function hexToRgba(hex, alpha) {
      const [r, g, b] = hexToRgb(hex);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    // Blend two hex colours: result = a * t + b * (1-t)
    function blendHex(a, b, t) {
      const [ar, ag, ab] = hexToRgb(a);
      const [br, bg, bb] = hexToRgb(b);
      return rgbToHex(
        ar * t + br * (1 - t),
        ag * t + bg * (1 - t),
        ab * t + bb * (1 - t),
      );
    }

    // Shift brightness by a factor (-1 to 1). Positive = lighter, negative = darker.
    function shiftBrightness(hex, amount) {
      const [r, g, b] = hexToRgb(hex);
      const shift = amount * 255;
      return rgbToHex(r + shift, g + shift, b + shift);
    }

    // Overlay a bright colour onto a background at low opacity to produce a muted tint.
    // For dark themes: 15% overlay. For light themes: 12% overlay.
    function overlayOnBg(colour, bg, isLight) {
      const alpha = isLight ? 0.12 : 0.15;
      return blendHex(colour, bg, alpha);
    }

    // WCAG relative luminance of a hex colour (sRGB).
    function relLuminance(hex) {
      const lin = v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      const [r, g, b] = hexToRgb(hex);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    }

    // Pick black or white for the strongest contrast on a background colour,
    // so text on the primary/accent passes WCAG AA regardless of theme hue.
    function bestTextOn(hex) {
      const L = relLuminance(hex);
      const onWhite = 1.05 / (L + 0.05);
      const onBlack = (L + 0.05) / 0.05;
      return onWhite >= onBlack ? '#ffffff' : '#000000';
    }

    selTheme.addEventListener('change', () => {
      applyTheme(selTheme.value);
      scheduleConfigSave();
    });

    // ═══════════════════════════════════════════════════════════════
    //  SPLITTER (§4.1)
    // ═══════════════════════════════════════════════════════════════
    let settingsPanelCollapsed = false;

    function setupSplitter() {
      const splitter = $('#splitter');
      const splitterToggle = $('#splitter-toggle');
      const leftPanel = $('#left-panel');
      const rightPanel = $('#right-panel');
      const mainArea = $('#main-area');
      let drag = null;
      let suppressClick = false;
      const horizontal = () => getComputedStyle(mainArea).flexDirection === 'row-reverse';
      let expandedWidth = horizontal() ? rightPanel.getBoundingClientRect().width
        : parseFloat(getComputedStyle(rightPanel).getPropertyValue('--rail-w')) || 320;

      function applyWidth() {
        if (settingsPanelCollapsed || !horizontal()) {
          rightPanel.style.removeProperty('flex-basis');
          return;
        }
        const style = getComputedStyle(rightPanel);
        const min = parseFloat(style.minWidth) || 258;
        const max = Math.min(parseFloat(style.maxWidth) || Infinity,
          mainArea.getBoundingClientRect().width - splitter.getBoundingClientRect().width
          - (parseFloat(getComputedStyle(leftPanel).minWidth) || 340));
        rightPanel.style.flexBasis = `${Math.max(min, Math.min(max, expandedWidth))}px`;
      }

      function endDrag() {
        drag = null;
        splitter.classList.remove('dragging');
        document.body.classList.remove('dragging');
      }

      // Resize the visually left rail; the queue remains the flexible sibling.
      // Use a delta so grabbing anywhere on the handle cannot jump its edge.
      splitter.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || settingsPanelCollapsed || !horizontal()) return;
        suppressClick = false;
        drag = { x: e.clientX, width: rightPanel.getBoundingClientRect().width, moved: false };
        e.preventDefault();
      });

      document.addEventListener('mousemove', (e) => {
        if (!drag) return;
        if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
        drag.moved = true;
        suppressClick = true;
        splitter.classList.add('dragging');
        document.body.classList.add('dragging');
        expandedWidth = drag.width + e.clientX - drag.x;
        applyWidth();
        // Remember the displayed width, not an overshoot beyond its limits.
        expandedWidth = parseFloat(rightPanel.style.flexBasis);
      });

      document.addEventListener('mouseup', () => {
        if (!drag) return;
        endDrag();
        // The mouse-generated click follows mouseup before the next task.
        setTimeout(() => { suppressClick = false; }, 0);
      });
      window.addEventListener('blur', () => {
        endDrag();
        suppressClick = false;
      });

      // ── Toggle button ──
      splitterToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (suppressClick) return;
        settingsPanelCollapsed = !settingsPanelCollapsed;
        rightPanel.classList.toggle('collapsed', settingsPanelCollapsed);
        splitterToggle.innerHTML = settingsPanelCollapsed ? '&#x25B6;' : '&#x25C0;';
        const label = settingsPanelCollapsed ? 'Show settings panel' : 'Hide settings panel';
        splitterToggle.title = settingsPanelCollapsed ? label : 'Drag to resize or click to hide settings panel';
        splitterToggle.setAttribute('aria-label', label);
        splitterToggle.setAttribute('aria-expanded', String(!settingsPanelCollapsed));
        applyWidth();
      });

      window.addEventListener('resize', () => {
        endDrag();
        suppressClick = false;
        applyWidth();
      });
      applyWidth();
    }

    // ═══════════════════════════════════════════════════════════════
    //  FILE QUEUE (§5)
    // ═══════════════════════════════════════════════════════════════

    // ── Render queue table ──
    // Differential update: only rebuilds rows whose data has changed,
    // and only updates cells within a row if the underlying values differ.
    // Falls back to a full rebuild when the row count changes.
    function renderQueue() {
      const existingRows = queueBody.children;
      updateHdrModeNote();

      // Full rebuild needed if row count changed
      if (existingRows.length !== queueData.length) {
        fullRenderQueue();
        return;
      }

      // Read settings once for target bitrate labels (#6)
      const settings = getTargetBitrateSettings();

      // Differential update - patch only what changed
      for (let i = 0; i < queueData.length; i++) {
        const item = queueData[i];
        const tr = existingRows[i];
        const statusLower = (item.status || 'pending').toLowerCase();

        // Update row class
        const wantClass = `status-${statusLower}` + (selectedRows.has(i) ? ' selected' : '');
        if (tr.className !== wantClass) {
          tr.className = wantClass;
          // Clear any leftover progress fill when status changes
          tr.style.removeProperty('--encode-progress');
        }

        // Cell 0: checkbox
        const cb = tr.children[0] && tr.children[0].firstChild;
        if (cb && cb.checked !== selectedRows.has(i)) {
          cb.checked = selectedRows.has(i);
        }

        // Cell 1: filename
        const c1 = tr.children[1];
        if (c1.lastChild?.textContent !== item.fileName) {
          c1.textContent = item.fileName;
          c1.title = item.fullPath || item.fileName;
        }

        // Cell 2: size
        const sizeText = formatBytes(item.sourceBytes);
        const c2 = tr.children[2];
        if (c2.textContent !== sizeText) c2.textContent = sizeText;

        // Cell 3: compressed (est.)
        const estText = formatEstimatedSize(item, settings);
        const c3 = tr.children[3];
        if (c3.textContent !== estText) c3.textContent = estText;

        // Cell 4: resolution
        const resText = (item.videoWidth && item.videoHeight)
          ? `${item.videoWidth}x${item.videoHeight}` : '';
        const c4 = tr.children[4];
        if (c4.textContent !== resText) c4.textContent = resText;

        // Cell 5: HDR type
        const hdrText = hdrTypeLabel(item);
        const c5 = tr.children[5];
        if (c5.textContent !== hdrText) c5.textContent = hdrText;
        if (c5.title !== hdrText) c5.title = hdrText;

        // Cell 6: source bitrate
        const srcText = item.videoBitrateMbps > 0
          ? `${item.videoBitrateMbps.toFixed(2)} Mbps` : '';
        const c6 = tr.children[6];
        if (c6.textContent !== srcText) c6.textContent = srcText;

        // Cell 7: target bitrate
        const tgtText = computeTargetBitrateLabel(item, settings);
        const c7 = tr.children[7];
        if (c7.textContent !== tgtText) c7.textContent = tgtText;

        // Cell 8: status badge
        const c8 = tr.children[8];
        const badge = c8.firstChild;
        if (badge) {
          const currentStatus = tr.dataset.status || '';
          if (currentStatus !== statusLower) {
            const icon = STATUS_ICONS[statusLower] || '';
            badge.innerHTML = '';
            if (icon) {
              const iconSpan = document.createElement('span');
              iconSpan.className = 'status-icon';
              iconSpan.innerHTML = icon;
              badge.appendChild(iconSpan);
            }
            badge.appendChild(document.createTextNode(item.status || 'Pending'));
            tr.dataset.status = statusLower;
          }
        }

        // Keep the compact (narrow-width) summary in sync on the filename cell
        const compact = compactRowSummary(item);
        const nameCell = tr.children[1];
        if (nameCell && nameCell.dataset.compact !== compact) nameCell.dataset.compact = compact;
        markRowFailure(tr, item);
      }
      updateBatchButtons();
    }

    function markRowFailure(tr, item) {
      const reason = item.status === 'Failed' ? failureLog.get(item.id) : null;
      markFailure(tr.children[1], reason, () => showFailure(item.fileName, reason));
    }

    function showFailure(fileName, reason) {
      const modal = $('#modal-failure');
      $('#failure-title').textContent = `${fileName} was not converted`;
      $('#failure-message').textContent = reason.message;
      $('#failure-tip').textContent = reason.tip;
      $('#failure-detail').textContent = reason.detail;
      modal.classList.add('visible');
      trapFocusInModal(modal);
      $('#failure-ok').focus();
    }

    function closeFailure() {
      const modal = $('#modal-failure');
      releaseFocusTrap(modal);
      modal.classList.remove('visible');
    }

    // Resolution / HDR / source-bitrate, joined for the compact secondary line
    // shown under the filename when those columns collapse at narrow widths.
    function compactRowSummary(item) {
      const parts = [];
      if (item.videoWidth && item.videoHeight) parts.push(`${item.videoWidth}x${item.videoHeight}`);
      const hdr = hdrTypeLabel(item);
      if (hdr) parts.push(hdr);
      if (item.videoBitrateMbps > 0) parts.push(`${item.videoBitrateMbps.toFixed(2)} Mbps`);
      return parts.join(' · ');
    }

    // ── Full queue rebuild (used when row count changes) ──
    function fullRenderQueue() {
	// Toggle empty-state placeholder
      const emptyState = $('#queue-empty-state');
      if (emptyState) {
        emptyState.classList.toggle('visible', queueData.length === 0);
      }
	  
      const fragment = document.createDocumentFragment();
      const settings = getTargetBitrateSettings(); // read DOM once (#6)
      for (let i = 0; i < queueData.length; i++) {
        const item = queueData[i];
        const tr = document.createElement('tr');
        const statusLower = (item.status || 'pending').toLowerCase();
        tr.className = `status-${statusLower}`;
        if (selectedRows.has(i)) tr.classList.add('selected');
        tr.dataset.index = i;
        tr.dataset.status = statusLower;
		if (statusLower === 'encoding' && i === currentEncodingIndex && currentEncodeProgress) {
          tr.style.setProperty('--encode-progress', currentEncodeProgress);
        }

        // Checkbox
        const tdCheck = document.createElement('td');
        tdCheck.className = 'col-check';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selectedRows.has(i);
        cb.setAttribute('aria-label', 'Select ' + item.fileName);
        tdCheck.appendChild(cb);
        tr.appendChild(tdCheck);

        // Filename
        const tdName = document.createElement('td');
        tdName.title = item.fullPath || item.fileName;
        tdName.textContent = item.fileName;
        tdName.dataset.compact = compactRowSummary(item);
        tr.appendChild(tdName);
		
		// Size
        const tdSize = document.createElement('td');
        tdSize.textContent = formatBytes(item.sourceBytes);
        tr.appendChild(tdSize);

        // Compressed (est.)
        const tdEst = document.createElement('td');
        tdEst.textContent = formatEstimatedSize(item, settings);
        tr.appendChild(tdEst);

        // Resolution
        const tdRes = document.createElement('td');
        tdRes.textContent = (item.videoWidth && item.videoHeight)
          ? `${item.videoWidth}x${item.videoHeight}` : '';
        tr.appendChild(tdRes);

        // HDR type
        const tdHdr = document.createElement('td');
        tdHdr.textContent = hdrTypeLabel(item);
        tdHdr.title = tdHdr.textContent;
        tr.appendChild(tdHdr);

        // Source bitrate
        const tdSrc = document.createElement('td');
        tdSrc.textContent = item.videoBitrateMbps > 0
          ? `${item.videoBitrateMbps.toFixed(2)} Mbps` : '';
        tr.appendChild(tdSrc);

        // Target bitrate (§5.7)
        const tdTgt = document.createElement('td');
        tdTgt.textContent = computeTargetBitrateLabel(item, settings);
        tr.appendChild(tdTgt);

        // Status badge
        const tdStatus = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = 'status-badge';
        const icon = STATUS_ICONS[statusLower] || '';
        if (icon) {
          const iconSpan = document.createElement('span');
          iconSpan.className = 'status-icon';
          iconSpan.innerHTML = icon;
          badge.appendChild(iconSpan);
        }
        badge.appendChild(document.createTextNode(item.status || 'Pending'));
        tdStatus.appendChild(badge);
        tr.appendChild(tdStatus);
        markRowFailure(tr, item);
        fragment.appendChild(tr);
      }
      queueBody.innerHTML = '';
      queueBody.appendChild(fragment);

      // Attach a single delegated click handler on the tbody
      // (re-attached on full rebuild since innerHTML clears it)
      queueBody.onclick = handleQueueRowClick;

      // Double-click to open source file in default player
      queueBody.ondblclick = (e) => {
        const tr = e.target.closest('tr');
        if (!tr) return;
        const i = parseInt(tr.dataset.index, 10);
        if (!isNaN(i) && i < queueData.length) {
          invoke('open_file', { path: queueData[i].fullPath }).catch(err => {
            console.error('Double-click open error:', err);
          });
        }
      };

	  updateBatchButtons();
    }

    // ── Delegated row click handler - toggles selection without full rebuild ──
    let reorderJustCompleted = false;

    function handleQueueRowClick(e) {
      // Skip selection change if a reorder drag just ended
      if (reorderJustCompleted) {
        reorderJustCompleted = false;
        return;
      }
      const tr = e.target.closest('tr');
      if (!tr) return;
      const i = parseInt(tr.dataset.index, 10);
      if (isNaN(i)) return;

      const isCheckbox = e.target.tagName === 'INPUT' && e.target.type === 'checkbox';

      const previousSelection = new Set(selectedRows);

      if (e.shiftKey && selectedRows.size > 0) {
        // Safe max without spread - avoids stack overflow at 50k+ items (#9)
        let last = -1;
        for (const r of selectedRows) { if (r > last) last = r; }
        const lo = Math.min(last, i);
        const hi = Math.max(last, i);
        for (let r = lo; r <= hi; r++) selectedRows.add(r);
      } else if (isCheckbox || e.ctrlKey || e.metaKey) {
        // Checkbox click or ctrl+click: toggle individual selection
        if (selectedRows.has(i)) selectedRows.delete(i);
        else selectedRows.add(i);
      } else {
        selectedRows.clear();
        selectedRows.add(i);
      }

      // Only toggle rows whose selection state actually changed (#8)
      const rows = queueBody.children;
      // Rows that were selected before but aren't now
      for (const r of previousSelection) {
        if (!selectedRows.has(r) && r < rows.length) {
          rows[r].classList.remove('selected');
          const cb = rows[r].children[0] && rows[r].children[0].firstChild;
          if (cb) cb.checked = false;
        }
      }
      // Rows that are selected now but weren't before
      for (const r of selectedRows) {
        if (!previousSelection.has(r) && r < rows.length) {
          rows[r].classList.add('selected');
          const cb = rows[r].children[0] && rows[r].children[0].firstChild;
          if (cb) cb.checked = true;
        }
      }

      // Sync select-all checkbox
      syncSelectAll();
    }

    const selectAllCheckbox = $('#select-all');

    // Skipped files lose their tick, or Skip would go on acting on them.
    function untick(ids) {
      queueData.forEach((item, i) => {
        if (!ids.includes(item.id) || !selectedRows.delete(i)) return;
        const tr = queueBody.children[i];
        if (!tr) return;
        tr.classList.remove('selected');
        const cb = tr.children[0]?.firstChild;
        if (cb) cb.checked = false;
      });
      syncSelectAll();
    }

    function syncSelectAll() {
      updateBatchButtons();
      if (queueData.length === 0) {
        selectAllCheckbox.checked = false;
        selectAllCheckbox.indeterminate = false;
      } else if (selectedRows.size === queueData.length) {
        selectAllCheckbox.checked = true;
        selectAllCheckbox.indeterminate = false;
      } else if (selectedRows.size > 0) {
        selectAllCheckbox.checked = false;
        selectAllCheckbox.indeterminate = true;
      } else {
        selectAllCheckbox.checked = false;
        selectAllCheckbox.indeterminate = false;
      }
    }

    selectAllCheckbox.addEventListener('change', () => {
      const rows = queueBody.children;
      if (selectAllCheckbox.checked) {
        for (let i = 0; i < queueData.length; i++) {
          selectedRows.add(i);
          if (rows[i]) {
            rows[i].classList.add('selected');
            const cb = rows[i].children[0] && rows[i].children[0].firstChild;
            if (cb) cb.checked = true;
          }
        }
      } else {
        selectedRows.clear();
        for (let i = 0; i < rows.length; i++) {
          rows[i].classList.remove('selected');
          const cb = rows[i].children[0] && rows[i].children[0].firstChild;
          if (cb) cb.checked = false;
        }
      }
      selectAllCheckbox.indeterminate = false;
      updateBatchButtons();
    });

    // ── Cached settings for target bitrate computation (#6) ──
    function getTargetBitrateSettings() {
      return {
        target: parseFloat(numBitrate.value) || 4,
        peakMultiplier: getCurrentPeakMultiplier(),
        qpI: parseInt(numQpI.value, 10) || 20,
        qpP: parseInt(numQpP.value, 10) || 22,
        crf: parseInt(numCrf.value, 10) || 20,
        rcMode: getCurrentRcMode(),
        targetCodecFamily: chkCompat.checked ? 'h264' : 'hevc',
        compatibilityMode: chkCompat.checked,
        toneMapHdr: selHdrMode.value === 'sdr',
      };
    }
	
	// ── HDR type label from queue item ──
    function hdrTypeLabel(item) {
      if (item.doviProfile != null) {
        if (item.doviProfile === 8 && item.doviBlCompatId === 1) {
          return item.hasHdr10plus ? 'DV8.1 + HDR10+' : 'DV8.1 (HDR10 base)';
        }
        return 'DV' + item.doviProfile + (item.hasHdr10plus ? ' + HDR10+' : '');
      }
      if (item.hasHdr10plus) return 'HDR10+';
      if (item.isHdr) {
        const ct = (item.colorTransfer || '').toLowerCase();
        if (ct === 'arib-std-b67') return 'HLG';
        return 'HDR10';
      }
      return 'SDR';
    }

	// ── Human-readable file size ──
    function formatBytes(n) {
      if (!n || n <= 0) return '-';
      if (n >= 1000000000) return (n / 1000000000).toFixed(2) + ' GB';
      return (n / 1000000).toFixed(1) + ' MB';
    }

    // ── Target bitrate label (§5.7) ──
    function computeTargetBitrateLabel(item, settings) {
      const mbps = item.videoBitrateMbps;
      const sourceCodec = (item.videoCodec || '').toLowerCase();
      // Codecs that cannot be stream-copied into MKV/MP4
      const isNonCopyable = ['gif', 'apng', 'mjpeg', 'webp'].includes(sourceCodec);

      if (!mbps || mbps <= 0) {
        if (settings.rcMode === 'CRF') {
          return `CRF ${settings.crf}`;
        }
        return `CQP (${settings.qpI}/${settings.qpP})`;
      }

      const isSameCodec = sourceCodec === settings.targetCodecFamily;

      if (mbps > settings.target * 1.15 || (mbps > settings.target && !isSameCodec)) {
        const peak = (settings.target * settings.peakMultiplier).toFixed(1).replace(/\.0$/, '');
        return `${settings.target}/${peak}Mbps (VBR)`;
      } else if (isNonCopyable || (settings.compatibilityMode && sourceCodec !== 'h264') || (settings.toneMapHdr && item.isHdr)) {
        if (settings.rcMode === 'CRF') {
          return `CRF ${settings.crf}`;
        }
        return `CQP (${settings.qpI}/${settings.qpP})`;
      } else if (mbps > 0) {
        return 'Copy';
      } else {
        if (settings.rcMode === 'CRF') {
          return `CRF ${settings.crf}`;
        }
        return `CQP (${settings.qpI}/${settings.qpP})`;
      }
    }

// ── Estimated output size (§2.4.0 Phase 1) ──
    // VBR's target is a bitrate budget, not an achieved average. Include
    // copied audio, and never present the budget as an exact output size.
    function computeEstimatedSize(item, settings) {
      if (!item.sourceBytes || item.sourceBytes <= 0) return null;

      const mbps = item.videoBitrateMbps;
      const sourceCodec = (item.videoCodec || '').toLowerCase();
      const isNonCopyable = ['gif', 'apng', 'mjpeg', 'webp'].includes(sourceCodec);

      // Have file size but no probe data yet
      if (!mbps || mbps <= 0) {
        if (!item.videoCodec) return null;
        // Probed but zero bitrate (image sequence) - quality-based encode
        return { variable: true };
      }

      const isSameCodec = sourceCodec === settings.targetCodecFamily;

      if (mbps > settings.target * 1.15 || (mbps > settings.target && !isSameCodec)) {
        // VBR decision
        const audioBps = (item.audioStreams || []).reduce((sum, stream) => {
          const sourceKbps = Number(stream.bitrateKbps) || 0;
          const outputKbps = settings.compatibilityMode &&
            !(stream.codec === 'aac' && sourceKbps <= 640)
            ? (sourceKbps ? Math.min(sourceKbps, 640) : 640)
            : sourceKbps;
          return sum + outputKbps * 1000;
        }, 0);
        const budgetBytes = ((settings.target * 1000000 + audioBps) * item.durationSecs) / 8;
        if (!Number.isFinite(budgetBytes) || budgetBytes <= 0) return null;
        return { bytes: Math.round(budgetBytes), approx: true, atTarget: true };
      } else if (isNonCopyable || (settings.compatibilityMode && sourceCodec !== 'h264') || (settings.toneMapHdr && item.isHdr)) {
        // Output size cannot be inferred from input size in quality-based mode.
        return { variable: true };
      } else if (mbps > 0) {
        // Copy decision
        return { bytes: item.sourceBytes, approx: false };
      }

      return null;
    }

    // ── Format estimated size for display ──
    function formatEstimatedSize(item, settings) {
      const est = computeEstimatedSize(item, settings);
      if (!est) return '-';
      if (est.variable) return 'Variable (quality-based)';
      const formatted = formatBytes(est.bytes);
      return est.atTarget ? `${formatted} target budget` : est.approx ? '~' + formatted : formatted;
    }

    // ── Update all target bitrate labels (#11: uses .children not querySelectorAll) ──
    function refreshTargetBitrates() {
      const rows = queueBody.children;
      const settings = getTargetBitrateSettings();
      for (let i = 0; i < rows.length && i < queueData.length; i++) {
        const td = rows[i].children[7];
        if (td) td.textContent = computeTargetBitrateLabel(queueData[i], settings);
      }
    }

// ── Update all estimated size labels (same trigger path as target bitrates) ──
    function refreshEstimatedSizes() {
      const rows = queueBody.children;
      const settings = getTargetBitrateSettings();
      for (let i = 0; i < rows.length && i < queueData.length; i++) {
        const td = rows[i].children[3];
        if (td) td.textContent = formatEstimatedSize(queueData[i], settings);
      }
    }

    // ── Debounced variant - coalesces rapid settings changes into one DOM walk ──
    function scheduleRefreshTargetBitrates() {
      if (targetBitrateDebounce) clearTimeout(targetBitrateDebounce);
      targetBitrateDebounce = setTimeout(() => {
        refreshTargetBitrates();
        refreshEstimatedSizes();
      }, 50);
    }

    // ── Debounced queue refresh - coalesces rapid fetch+render cycles ──
    // Multiple sources (probeFileAt completions, Tauri events) can all
    // request a queue refresh within milliseconds of each other. This
    // collapses them into a single IPC call + render.
    function scheduleQueueRefresh() {
      if (queueRefreshDebounce) clearTimeout(queueRefreshDebounce);
      queueRefreshDebounce = setTimeout(async () => {
        await fetchQueue();
        renderQueue();
		checkAv1Auto();
      }, 80);
	}

    // ── Debounced render-only (no IPC) ──
    // Used by delta events (queue-item-probed) that already patch
    // queueData locally — we just need a single coalesced renderQueue()
    // call rather than one per event. Separate timer from
    // scheduleQueueRefresh so a pending delta-render doesn't cancel
    // an in-flight full refresh.
    let queueRenderDebounce = null;
    function scheduleQueueRender() {
      if (queueRenderDebounce) clearTimeout(queueRenderDebounce);
      queueRenderDebounce = setTimeout(() => {
        renderQueue();
        checkAv1Auto();
      }, 80);
    }
	  
	  async function fetchQueue() {
      const fetched = await invoke('get_queue');
      queueData = batchRunning ? keepBatchStatuses(queueData, fetched) : fetched;
      // The backend queue is a snapshot from before encoding started.
      // During a batch, the encoding item's status is only tracked on the
      // frontend via queue-item-updated events. Re-apply it after every
      // backend fetch so renders show the correct status.
      if (batchRunning && currentEncodingIndex >= 0 && currentEncodingIndex < queueData.length) {
        queueData[currentEncodingIndex].status = 'Encoding';
      }
    }

    // ── Add files via backend ──
    function addFilesToQueue(paths) {
      return intake.track(addAndProbe(paths));
    }

    async function addAndProbe(paths) {
      if (!paths || paths.length === 0) return;
      try {
        const { startIndex, count } = await invoke('add_files_to_queue', { paths });
        // Re-fetch full queue to stay in sync
        await fetchQueue();
        renderQueue();
        // Probe newly-added items by index range - no path lookups (#2)
        for (let i = startIndex; i < startIndex + count; i++) {
          if (i < queueData.length && (queueData[i].status || '').toLowerCase() === 'pending') {
            probeFileAt(i);
          }
        }
      } catch (e) {
        console.error('addFilesToQueue error:', e);
      }
    }

    // ── Probe a single file (async, non-blocking) ──
    // The backend emits a queue-item-probed event on both success and
    // failure paths (#3c), carrying the post-probe row. That listener
    // patches queueData[index] and schedules the render, so we don't
    // need to refetch here. On invoke error (Rust command-level
    // failure, not probe failure), schedule a full refresh as a
    // belt-and-braces fallback in case the event never fired.
    function probeFileAt(index) {
      return intake.track(probeRow(index));
    }

    async function probeRow(index) {
      const id = queueData[index]?.id;
      if (!id) return;
      try {
        await invoke('probe_file', { index, id });
      } catch (e) {
        console.warn(`Probe failed for index ${index}:`, e);
        scheduleQueueRefresh();
      }
    }

	// ── Auto-check Preserve AV1 if any file is AV1 ──
    function checkAv1Auto() {
      const anyAv1 = queueData.some(item => (item.videoCodec || '').toLowerCase() === 'av1');
      if (anyAv1 && !chkPreserveAv1.checked && !chkCompat.checked) {
        chkPreserveAv1.checked = true;
        updateEncoderSummary();
        scheduleConfigSave();
      }
    }
	
    // ── Queue buttons ──
    function setupQueueButtons() {
      $('#btn-add-files').addEventListener('click', async () => {
        try {
          const selected = await dialogOpen({
            multiple: true,
            filters: [{
              name: 'Video / GIF Files',
              extensions: ['mkv','mp4','avi','ts','m2ts','wmv','mov','webm','m4v','gif']
            }]
          });
          if (selected) {
            const paths = Array.isArray(selected) ? selected : [selected];
            await addFilesToQueue(paths);
          }
        } catch (e) {
          console.error('File dialog error:', e);
        }
      });

      $('#btn-clear-all').addEventListener('click', async () => {
        if (listLocked()) return;
        try {
          await invoke('clear_all_queue');
          queueData = [];
          selectedRows.clear();
          renderQueue();
          syncSelectAll();
        } catch (e) {
          console.error('Clear all error:', e);
        }
      });
    }

    // ── Drag-and-drop (§5.1) ──
    function setupDragAndDrop() {
      const container = $('#queue-container');
      let dragCounter = 0;

      // Tauri v2 file drop events
      listen('tauri://drag-enter', () => {
        dragCounter++;
        dropOverlay.classList.add('visible');
      });

      listen('tauri://drag-leave', () => {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          dropOverlay.classList.remove('visible');
        }
      });

      listen('tauri://drag-drop', async (event) => {
        dragCounter = 0;
        dropOverlay.classList.remove('visible');
        const paths = event.payload?.paths || event.payload;
        if (Array.isArray(paths) && paths.length > 0) {
          await addFilesToQueue(paths);
        }
      });

      // Browser-level fallback for platforms where Tauri native drag
      // events don't fire
      document.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });

      document.addEventListener('dragenter', () => {
        dragCounter++;
        dropOverlay.classList.add('visible');
      });

      document.addEventListener('dragleave', () => {
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          dropOverlay.classList.remove('visible');
        }
      });

      document.addEventListener('drop', (e) => {
        e.preventDefault();
        dragCounter = 0;
        dropOverlay.classList.remove('visible');
      });
    }

    // ── Clipboard paste (§5.1 / §15.4) ──
    function setupClipboardPaste() {
      document.addEventListener('keydown', async (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'v') {
          // Only paste into the queue area
          const active = document.activeElement;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
          e.preventDefault();
          try {
            const text = await navigator.clipboard.readText();
            if (text) {
              const paths = text.split(/[\r\n]+/).map(s => s.trim()).filter(Boolean);
              if (paths.length > 0) await addFilesToQueue(paths);
            }
          } catch (err) {
            console.warn('Clipboard paste failed:', err);
          }
        }
      });
    }

    // ── Keyboard shortcuts (§5.8) ──
    function setupKeyboardShortcuts() {
      document.addEventListener('keydown', async (e) => {
        // Ignore if focused on an input
        const active = document.activeElement;
        if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;

        // The open menu names the files it acts on; the shortcuts act on the ticked ones.
        const command = e.ctrlKey || e.metaKey;
        if (contextMenu.classList.contains('visible')
            && (e.key === 'Delete' || e.key === 'Backspace' || (command && (e.key === 'r' || e.key === 'a')))) {
          e.preventDefault();
          return;
        }

        // Delete / Backspace - remove selected
        if ((e.key === 'Delete' || e.key === 'Backspace') && !listLocked() && selectedRows.size > 0) {
          e.preventDefault();
          try {
            await invoke('remove_queue_items', { indices: Array.from(selectedRows) });
            selectedRows.clear();
            await fetchQueue();
            renderQueue();
            syncSelectAll();
          } catch (err) {
            console.error('Delete key remove error:', err);
          }
          return;
        }

        // Ctrl+A - select all
        if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
          e.preventDefault();
          selectedRows.clear();
          for (let i = 0; i < queueData.length; i++) selectedRows.add(i);
          renderQueue();
          syncSelectAll();
          return;
        }

        // Ctrl+R - re-queue selected
        if ((e.ctrlKey || e.metaKey) && e.key === 'r' && !listLocked() && selectedRows.size > 0) {
          e.preventDefault();
          try {
            await invoke('requeue_items', { indices: Array.from(selectedRows) });
            await fetchQueue();
            renderQueue();
          } catch (err) {
            console.error('Requeue shortcut error:', err);
          }
          return;
        }
      });
    }

    // ── Drag reorder (§5.9) - mouse-event based ──
    // Tauri's native drag-drop handler intercepts HTML5 drag events, so
    // row reordering uses mousedown/mousemove/mouseup instead.
    let reorderActive = false;
    let reorderSourceIndex = null;
    let reorderStartY = 0;
    let reorderLastIndicator = null; // { index, position: 'above'|'below' }
    const REORDER_THRESHOLD = 5; // pixels before drag activates

    function setupDragReorder() {
      queueBody.addEventListener('mousedown', (e) => {
        if (listLocked() || e.button !== 0) return;
        const tr = e.target.closest('tr');
        if (!tr) return;
        reorderSourceIndex = parseInt(tr.dataset.index, 10);
        if (isNaN(reorderSourceIndex)) { reorderSourceIndex = null; return; }
        reorderStartY = e.clientY;
        reorderActive = false;
        reorderLastIndicator = null;
      });

      document.addEventListener('mousemove', (e) => {
        if (reorderSourceIndex === null) return;
        const rows = queueBody.children;

        // Activate after passing the drag threshold
        if (!reorderActive) {
          if (Math.abs(e.clientY - reorderStartY) < REORDER_THRESHOLD) return;
          reorderActive = true;
          if (rows[reorderSourceIndex]) {
            rows[reorderSourceIndex].classList.add('drag-source');
          }
        }

        // Clear only the previous indicator (#7)
        if (reorderLastIndicator) {
          const prevRow = rows[reorderLastIndicator.index];
          if (prevRow) prevRow.classList.remove('drag-over-above', 'drag-over-below');
        }

        // Find which gap the cursor is closest to.
        // We calculate the insertion point as: above row N means "insert before N",
        // below row N means "insert after N". We skip showing anything on the
        // source row's own position since moving it there is a no-op.
        let closestRow = null;
        let position = null;

        for (let i = 0; i < rows.length; i++) {
          const rect = rows[i].getBoundingClientRect();
          if (e.clientY < rect.top || e.clientY > rect.bottom) continue;

          const midY = rect.top + rect.height / 2;
          if (e.clientY < midY) {
            // Cursor is in the top half - insertion line goes above this row
            // That means "insert before row i"
            // Skip if this would be a no-op (inserting before the source or after the row above it)
            if (i === reorderSourceIndex || i === reorderSourceIndex + 1) break;
            closestRow = i;
            position = 'above';
          } else {
            // Cursor is in the bottom half - insertion line goes below this row
            // That means "insert after row i"
            // Skip if no-op (inserting after the source or before the row below it)
            if (i === reorderSourceIndex || i === reorderSourceIndex - 1) break;
            closestRow = i;
            position = 'below';
          }
          break;
        }

        // Handle cursor above/below the entire table
        if (closestRow === null && rows.length > 0) {
          const firstRect = rows[0].getBoundingClientRect();
          const lastRect = rows[rows.length - 1].getBoundingClientRect();
          if (e.clientY < firstRect.top && reorderSourceIndex !== 0) {
            closestRow = 0;
            position = 'above';
          } else if (e.clientY > lastRect.bottom && reorderSourceIndex !== rows.length - 1) {
            closestRow = rows.length - 1;
            position = 'below';
          }
        }

        if (closestRow !== null && position) {
          rows[closestRow].classList.add(position === 'above' ? 'drag-over-above' : 'drag-over-below');
          reorderLastIndicator = { index: closestRow, position };
        } else {
          reorderLastIndicator = null;
        }
      });

      document.addEventListener('mouseup', async (e) => {
        if (reorderSourceIndex === null) return;

        const wasActive = reorderActive;
        const fromIndex = reorderSourceIndex;
        const indicator = reorderLastIndicator;

        // Clean up visual state - only the affected rows (#7)
        const rows = queueBody.children;
        if (rows[fromIndex]) {
          rows[fromIndex].classList.remove('drag-source');
        }
        if (indicator && rows[indicator.index]) {
          rows[indicator.index].classList.remove('drag-over-above', 'drag-over-below');
        }
        reorderSourceIndex = null;
        reorderActive = false;
        reorderLastIndicator = null;

        if (!wasActive || !indicator) return;

        // Prevent the click handler from firing after a reorder drag
        reorderJustCompleted = true;

        // Calculate the target index from the indicator position.
        // "above row N" = insert at index N (pushing N down)
        // "below row N" = insert at index N+1
        let toIndex = indicator.position === 'above' ? indicator.index : indicator.index + 1;

        // Adjust for the removal of the source - when the source is before
        // the target, removing it shifts everything above the target down by one.
        if (fromIndex < toIndex) toIndex--;

        // Clamp
        toIndex = Math.max(0, Math.min(toIndex, queueData.length - 1));

        if (fromIndex !== toIndex) {
          try {
            await invoke('move_queue_item', { from: fromIndex, to: toIndex });
            selectedRows.clear();
            await fetchQueue();
            renderQueue();
          } catch (err) {
            console.error('Move item error:', err);
          }
        }
      });
    }

    // ═══════════════════════════════════════════════════════════════
    //  SETTINGS LISTENERS
    // ═══════════════════════════════════════════════════════════════
    function setupSettingsListeners() {
      // Codec/mode change → refresh encoder summary, target bitrates, RC visibility
	  
      // Mutual exclusion: toggle off conflicting options (never gray out)
      chkPreserveAv1.addEventListener('change', () => {
        if (chkPreserveAv1.checked) {
          chkCompat.checked = false;
          selHdrMode.value = compatHdr.apply(selHdrMode.value, false);
        }
        updateEncoderSummary();
        updateHdrModeNote();
        updateBatchButtons();
        updateRcModeVisibility();
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      chkCompat.addEventListener('change', () => {
        if (chkCompat.checked) {
          av1BeforeCompat = chkPreserveAv1.checked;
          chkPreserveAv1.checked = false;
        } else {
          chkPreserveAv1.checked = av1BeforeCompat;
        }
        selHdrMode.value = compatHdr.apply(selHdrMode.value, chkCompat.checked);
        updateHdrModeNote();
        updateBatchButtons();
        updateEncoderSummary();
        updateRcModeVisibility();
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });
	  
      numBitrate.addEventListener('change', () => {
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      for (const btn of peakToggle.querySelectorAll('button')) {
        btn.addEventListener('click', () => {
          setPeakMultiplier(btn.dataset.peak);
          scheduleRefreshTargetBitrates();
          scheduleConfigSave();
        });
      }

      numQpI.addEventListener('change', () => {
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      numQpP.addEventListener('change', () => {
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      numCrf.addEventListener('change', () => {
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      selHdrMode.addEventListener('change', () => {
        if (selHdrMode.value !== 'sdr') {
          if (chkCompat.checked) chkPreserveAv1.checked = av1BeforeCompat;
          chkCompat.checked = false;
          compatHdr.forget();
          updateRcModeVisibility();
        }
        updateHdrModeNote();
        updateBatchButtons();
        updateEncoderSummary();
        scheduleRefreshTargetBitrates();
        scheduleConfigSave();
      });

      chkPrecision.addEventListener('change', applyPrecisionMode);

      // RC mode toggle (QP / CRF)
      for (const btn of rcToggle.querySelectorAll('button')) {
        btn.addEventListener('click', () => {
          setRateControlMode(btn.dataset.mode);
          scheduleRefreshTargetBitrates();
          scheduleConfigSave();
        });
      }

      // Output mode radio group
      for (const radio of radioOutputMode) {
        radio.addEventListener('change', () => {
          updateOutputModeUI();
          scheduleConfigSave();
        });
      }

      // Simple save-on-change for remaining controls
      const simpleSaveControls = [
        txtOutputFolder,
        chkOverwrite, chkDeleteSource, chkSaveLog, chkToast, chkAutoClear,
        chkPrecision, chkHardwareDecoding, numThreads, chkLowPriority, selPostAction, txtCustomCmd, numCountdown, selGpu,
        selTempLocation, txtCustomTemp, chkCheckUpdates
      ];
      for (const el of simpleSaveControls) {
        el.addEventListener('change', scheduleConfigSave);
      }

      for (const el of [selPostAction, txtCustomCmd]) {
        el.addEventListener('change', () => {
          if (selPostAction.value === 'Custom Command') customCommandGate.choose();
        });
      }

      // Unticking during a batch stops any further deleting.
      chkDeleteSource.addEventListener('change', () => {
        if (!batchRunning && !batchStarting) return;
        if (chkDeleteSource.checked) {
          appendLog('Delete source ticked during a batch: it applies from the next batch.');
        } else {
          invoke('keep_sources');
          appendLog(getOutputMode() === 'replace'
            ? 'Delete source unticked. "Replace source" still replaces each original; Cancel all stops the batch.'
            : 'Delete source unticked: no more originals will be deleted in this batch.');
        }
      });

      // Post-action: show/hide custom command row
      selPostAction.addEventListener('change', toggleCustomCommand);
      selTempLocation.addEventListener('change', () => {
        rowCustomTemp.hidden = selTempLocation.value !== 'custom';
        scheduleConfigSave();
      });
      btnCustomTemp.addEventListener('click', async () => {
        const selected = await dialogOpen({ directory: true, multiple: false, title: 'Choose temporary files folder' });
        if (typeof selected === 'string' && selected) {
          txtCustomTemp.value = selected;
          scheduleConfigSave();
        }
      });
    }

    function toggleCustomCommand() {
      const isNone = selPostAction.value === 'None';
      rowCustomCmd.classList.toggle('hidden', selPostAction.value !== 'Custom Command');
      rowCountdown.classList.toggle('hidden', isNone);
    }

    function getOutputMode() {
      const checked = document.querySelector('input[name="output-mode"]:checked');
      return checked ? checked.value : 'folder';
    }

    function setOutputMode(mode) {
      for (const radio of radioOutputMode) {
        radio.checked = radio.value === mode;
      }
      updateOutputModeUI();
    }

    function updateOutputModeUI() {
      const mode = getOutputMode();
      const disableFolder = mode !== 'folder';
      txtOutputFolder.disabled = disableFolder;
      txtOutputFolder.style.opacity = disableFolder ? '0.4' : '1';
      $('#btn-browse-output').disabled = disableFolder;
      $('#btn-browse-output').style.opacity = disableFolder ? '0.4' : '1';
    }

    // ── Rate control mode helpers ──
    function getCurrentRcMode() {
      const activeBtn = rcToggle.querySelector('button.active');
      return activeBtn ? activeBtn.dataset.mode : 'QP';
    }

    function setRateControlMode(mode) {
      for (const btn of rcToggle.querySelectorAll('button')) {
        const isActive = btn.dataset.mode === mode;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', isActive);
      }
      if (mode === 'CRF') {
        rowQp.style.display = 'none';
        rowCrf.classList.remove('hidden');
      } else {
        rowQp.style.display = 'flex';
        rowCrf.classList.add('hidden');
      }
    }

    function isSoftwareEncoder(name) {
      return name === 'libx265' || name === 'libx264' || name === 'libsvtav1';
    }

    // ── Peak multiplier toggle helpers ──
    function getCurrentPeakMultiplier() {
      const activeBtn = peakToggle.querySelector('button.active');
      return activeBtn ? parseFloat(activeBtn.dataset.peak) : 1.5;
    }

    function setPeakMultiplier(value) {
      const str = String(value);
      for (const btn of peakToggle.querySelectorAll('button')) {
        const isActive = btn.dataset.peak === str;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', isActive);
      }
    }

    // ── Quality profiles ──────────────────────────────────────
    // The average user picks a named profile instead of touching raw
    // bitrate/QP/CRF. Each profile just sets the existing controls, so the
    // start_batch payload and config persistence are unchanged. Editing any
    // advanced control switches the active profile to "Custom".
    function setupProfiles() {
      const profileList = $('#profile-list');
      if (!profileList) return;
      const cards = Array.from(profileList.querySelectorAll('.profile-card'));

      // Profiles map to engine settings. QP is used (works on hardware and
      // software); CRF stays an Advanced/Custom choice. targetBitrate is the
      // shrink threshold: files above it are shrunk to it, files below are
      // re-encoded for quality at the QP values.
      const PROFILES = {
        'archive-high':     { bitrate: 12, rc: 'QP', qpI: 18, qpP: 20, peak: '2.5', compat: false, av1: true },
        'archive-balanced': { bitrate: 6,  rc: 'QP', qpI: 20, qpP: 22, peak: '2',   compat: false, av1: true },
        'space-saver':      { bitrate: 3,  rc: 'QP', qpI: 24, qpP: 26, peak: '1.5', compat: false, av1: true },
        'max-compat':       { bitrate: 6,  rc: 'QP', qpI: 22, qpP: 24, peak: '1.5', compat: true,  av1: false },
      };

      let applying = false;

      function setActiveCard(name) {
        for (const c of cards) {
          const on = c.dataset.profile === name;
          c.classList.toggle('active', on);
          c.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
      }

      function applyProfile(name) {
        if (name === 'custom') {
          setActiveCard('custom');
          try { localStorage.setItem('histv-profile', 'custom'); } catch (e) {}
          return;
        }
        const p = PROFILES[name];
        if (!p) return;
        applying = true;
        numBitrate.value = p.bitrate;
        setRateControlMode(p.rc);
        numQpI.value = p.qpI;
        numQpP.value = p.qpP;
        setPeakMultiplier(p.peak);
        // Presets decide AV1; remember it only when one turns Compatibility on.
        if (!chkCompat.checked) av1BeforeCompat = p.compat && chkPreserveAv1.checked;
        chkCompat.checked = p.compat;
        chkPreserveAv1.checked = p.av1;
        selHdrMode.value = compatHdr.apply(selHdrMode.value, p.compat);
        updateHdrModeNote();
        updateBatchButtons();
        chkPrecision.checked = false;
        applying = false;
        updateRcModeVisibility();
        updateEncoderSummary();
        scheduleRefreshTargetBitrates(); // refresh queue est./target columns for the new profile
        scheduleConfigSave();
        setActiveCard(name);
        try { localStorage.setItem('histv-profile', name); } catch (e) {}
      }

      function markCustom() {
        if (applying) return;
        setActiveCard('custom');
        try { localStorage.setItem('histv-profile', 'custom'); } catch (e) {}
      }

      for (const c of cards) {
        c.addEventListener('click', () => applyProfile(c.dataset.profile));
      }

      // Editing any advanced control -> Custom (guarded against profile apply).
      for (const el of [numBitrate, numQpI, numQpP, numCrf, numThreads]) {
        if (el) el.addEventListener('input', markCustom);
      }
      for (const el of [selHdrMode, chkPreserveAv1, chkCompat, chkPrecision]) {
        if (el) el.addEventListener('change', markCustom);
      }
      for (const btn of rcToggle.querySelectorAll('button')) btn.addEventListener('click', markCustom);
      for (const btn of peakToggle.querySelectorAll('button')) btn.addEventListener('click', markCustom);

      // Init: respect last choice; smart-default to Balanced on first launch.
      let saved = null;
      try { saved = localStorage.getItem('histv-profile'); } catch (e) {}
      if (saved === 'custom') {
        setActiveCard('custom');           // keep loadConfig-restored values
      } else if (saved && PROFILES[saved]) {
        applyProfile(saved);
      } else {
        applyProfile('archive-balanced');  // smart default for new users
      }
    }

    // Resolve the active encoder for the current settings. Used by both
    // the encoder summary display and the RC mode visibility logic.
    function resolveActiveEncoder() {
      let family = 'hevc';
      if (chkCompat.checked) family = 'h264';
      else if (chkPreserveAv1.checked) family = 'av1';

      const swFallback = family === 'h264' ? 'libx264' : family === 'av1' ? 'libsvtav1' : 'libx265';
      let encoder;
      if (chkPrecision.checked) {
        encoder = swFallback;
      } else {
        const candidates = videoEncoders.filter(e => e.codecFamily === family);
        const match = candidates.find(e => e.isHardware) || candidates[0];
        encoder = match ? match.name : swFallback;
      }
      return { family, encoder };
    }

    function updateRcModeVisibility() {
      const { encoder } = resolveActiveEncoder();
      if (isSoftwareEncoder(encoder)) {
        rowRcMode.style.display = 'flex';
      } else {
        if (!chkPrecision.checked) {
          rowRcMode.style.display = 'none';
          // A remembered encoder list may be stale: only a finished test
          // changes the chosen mode.
          if (encoderDetectionDone) setRateControlMode('QP');
        }
      }
    }

    /// When precision mode is toggled, force software encoder + CRF, or
    /// restore the previous selection when untoggled.
    let prePrecisionRcMode = '';
    function applyPrecisionMode() {
      if (chkPrecision.checked) {
        prePrecisionRcMode = getCurrentRcMode();
        // Force CRF mode
        rowRcMode.style.display = 'flex';
        setRateControlMode('CRF');
        for (const btn of rcToggle.querySelectorAll('button')) {
          btn.disabled = true;
          btn.style.opacity = '0.4';
        }
      } else {
        for (const btn of rcToggle.querySelectorAll('button')) {
          btn.disabled = false;
          btn.style.opacity = '1';
        }
        if (prePrecisionRcMode) {
          setRateControlMode(prePrecisionRcMode);
        }
        updateRcModeVisibility();
      }
      updateEncoderSummary();
      scheduleRefreshTargetBitrates();
      scheduleConfigSave();
    }

    // ═══════════════════════════════════════════════════════════════
    //  ENCODER DETECTION (§8)
    // ═══════════════════════════════════════════════════════════════
    // ── Encoder summary line (§2.4.0) ──
    function updateEncoderSummary() {
      const { family, encoder } = resolveActiveEncoder();
      const isHw = !encoder.startsWith('lib');
      const familyLabel = family === 'h264' ? 'H.264' : family === 'av1' ? 'AV1' : 'HEVC';
      encoderSummary.textContent = `Encoder: ${encoder} (${isHw ? 'HW' : 'SW'}) - ${familyLabel}`;
    }

    // ═══════════════════════════════════════════════════════════════
    //  BOTTOM PANEL TOGGLE & RESIZE (§11)
    // ═══════════════════════════════════════════════════════════════
    function setupBottomPanel() {
      const handle = $('#log-resize-handle');
      const panel = $('#bottom-panel');
      const app = $('#app');
      let preferredHeight = 210;
      try {
        const saved = Number(localStorage.getItem('video-transcoder.logHeight'));
        if (Number.isFinite(saved) && saved >= 80) preferredHeight = saved;
      } catch (_) { /* Layout preferences are optional. */ }
      let drag = null;
      function bounds() {
        const height = app.getBoundingClientRect().height;
        const chrome = panel.getBoundingClientRect().height - bottomPanelBody.getBoundingClientRect().height;
        // Reserve controls plus useful queue space, even on a small window.
        const controls = ['#top-bar', '#left-panel .panel-header', '#destination-bar', '#toolbar']
          .reduce((sum, selector) => sum + ($(selector)?.getBoundingClientRect().height || 0), 0);
        const max = Math.max(0, Math.floor(Math.min(height * 0.45, height - chrome - Math.max(260, controls + 100))));
        return { min: Math.min(80, max), max };
      }
      function refresh() {
        const open = bottomPanelBody.classList.contains('open');
        handle.hidden = !open;
        bottomPanelArrow.textContent = open ? '\u25BC' : '\u25B2';
        bottomPanelToggle.setAttribute('aria-expanded', String(open));
        if (!open) return;
        const { min, max } = bounds();
        const height = Math.round(Math.max(min, Math.min(max, preferredHeight)));
        bottomPanelBody.style.height = `${height}px`;
        handle.setAttribute('aria-valuemin', String(min));
        handle.setAttribute('aria-valuemax', String(max));
        handle.setAttribute('aria-valuenow', String(height));
      }
      function setHeight(height) {
        const { min, max } = bounds();
        preferredHeight = Math.max(min, Math.min(max, height));
        refresh();
      }
      function saveHeight() {
        try { localStorage.setItem('video-transcoder.logHeight', String(preferredHeight)); } catch (_) { /* Optional. */ }
      }
      function stopDrag() {
        if (!drag) return;
        const id = drag.id;
        drag = null;
        if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
        document.body.classList.remove('resizing-log');
        saveHeight();
      }
      handle.addEventListener('pointerdown', e => {
        if (e.button !== 0 || drag) return;
        e.preventDefault();
        drag = { id: e.pointerId, y: e.clientY, height: bottomPanelBody.getBoundingClientRect().height };
        handle.setPointerCapture(e.pointerId);
        document.body.classList.add('resizing-log');
      });
      handle.addEventListener('pointermove', e => {
        if (drag && e.pointerId === drag.id) setHeight(drag.height + drag.y - e.clientY);
      });
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(event, stopDrag);
      handle.addEventListener('keydown', e => {
        const current = bottomPanelBody.getBoundingClientRect().height;
        const { min, max } = bounds();
        const values = { ArrowUp: current + 20, ArrowDown: current - 20, Home: min, End: max };
        if (!(e.key in values)) return;
        e.preventDefault();
        setHeight(values[e.key]);
        saveHeight();
      });
      bottomPanelToggle.addEventListener('click', () => {
        stopDrag();
        bottomPanelBody.classList.toggle('open');
        refresh();
        scheduleConfigSave();
      });
      window.addEventListener('blur', stopDrag);
      window.addEventListener('resize', () => { stopDrag(); refresh(); });
      // Account for wrapped controls and layout/theme changes without changing the user's preferred size.
      const observer = new ResizeObserver(refresh);
      for (const element of [app, $('#status-strip'), $('#toolbar'), $('#destination-bar')]) {
        if (element) observer.observe(element);
      }
      refresh();
    }

    let lastLogMessage = '';
    let lastLogElement = null;
    let lastLogCount = 0;
    let logScrollPending = false;
    const MAX_LOG_LINES = 5000;

    // ── Log line classification ──
    function classifyLog(msg) {
      const trimmed = msg.trimStart();
      if (trimmed.startsWith('CMD:') || trimmed.startsWith('CMD (fallback):'))
        return { cls: 'log-line-cmd', filter: 'cmd' };
      if (trimmed.startsWith('[detect]'))
        return { cls: 'log-line-detect', filter: 'detect' };
      if (trimmed.includes('ERROR'))
        return { cls: 'log-line-error', filter: 'error' };
      if (trimmed.includes('WARNING'))
        return { cls: 'log-line-warn', filter: 'warn' };
      if (trimmed.startsWith('Done →') || trimmed.startsWith('Remuxed') || trimmed.startsWith('Batch done') || trimmed.startsWith('Batch cancelled'))
        return { cls: 'log-line-result', filter: 'result' };
      if (/^\[\d+\/\d+\]/.test(trimmed))
        return { cls: 'log-line-file', filter: '' };
      return { cls: '', filter: '' };
    }

    // Active log filters - categories that are currently hidden
    let logHiddenFilters = new Set();

    function appendLog(msg) {
      // Deduplicate consecutive identical messages
      if (msg === lastLogMessage && lastLogElement) {
        lastLogCount++;
        let counter = lastLogElement.querySelector('.log-repeat-count');
        if (!counter) {
          counter = document.createElement('span');
          counter.className = 'log-repeat-count';
          lastLogElement.appendChild(counter);
        }
        counter.textContent = `(x${lastLogCount})`;
        scheduleLogScroll();
        return;
      }

      lastLogMessage = msg;
      lastLogCount = 1;

      const { cls, filter } = classifyLog(msg);
      const line = document.createElement('div');
      line.textContent = msg;
      if (cls) line.classList.add(cls);
      if (filter) {
        line.dataset.logFilter = filter;
        if (logHiddenFilters.has(filter)) line.classList.add('log-hidden');
      }
      logContent.appendChild(line);
      lastLogElement = line;

      // Cap log at MAX_LOG_LINES (#4)
      while (logContent.childElementCount > MAX_LOG_LINES) {
        logContent.removeChild(logContent.firstChild);
      }

      scheduleLogScroll();
    }

    // ── Log filter button handling ──
    function setupLogFilters() {
      const filterBtns = document.querySelectorAll('.log-filter-btn');
      filterBtns.forEach(btn => {
        btn.addEventListener('click', () => {
          const filter = btn.dataset.filter;

          if (filter === 'all') {
            const allActive = btn.classList.contains('active');
            filterBtns.forEach(b => {
              if (allActive) {
                b.classList.remove('active');
                if (b.dataset.filter !== 'all') logHiddenFilters.add(b.dataset.filter);
              } else {
                b.classList.add('active');
                logHiddenFilters.delete(b.dataset.filter);
              }
            });
          } else {
            btn.classList.toggle('active');
            if (btn.classList.contains('active')) {
              logHiddenFilters.delete(filter);
            } else {
              logHiddenFilters.add(filter);
            }
            const allBtn = document.querySelector('.log-filter-btn[data-filter="all"]');
            const categoryBtns = [...filterBtns].filter(b => b.dataset.filter !== 'all');
            const allOn = categoryBtns.every(b => b.classList.contains('active'));
            allBtn.classList.toggle('active', allOn);
          }

          // Sync aria-pressed on all filter buttons
          filterBtns.forEach(b => b.setAttribute('aria-pressed', b.classList.contains('active')));

          const lines = logContent.children;
          for (let i = 0; i < lines.length; i++) {
            const f = lines[i].dataset.logFilter;
            if (f) {
              lines[i].classList.toggle('log-hidden', logHiddenFilters.has(f));
            }
          }
        });
      });
    }

    // Batch scroll updates via requestAnimationFrame (#4)
    function scheduleLogScroll() {
      if (logScrollPending) return;
      logScrollPending = true;
      requestAnimationFrame(() => {
        logContent.scrollTop = logContent.scrollHeight;
        logScrollPending = false;
      });
    }

    // ═══════════════════════════════════════════════════════════════
    //  TOOLTIPS (JS-positioned, not clipped by overflow)
    // ═══════════════════════════════════════════════════════════════
    function setupTooltips() {
      const popup = $('#tooltip-popup');
      let hideTimeout = null;

      function showFor(icon) {
        const container = icon.closest('.has-tooltip');
        if (!container) return;
        const textEl = container.querySelector('.tooltip-text');
        if (!textEl) return;

        if (hideTimeout) { clearTimeout(hideTimeout); hideTimeout = null; }

        popup.textContent = textEl.textContent;
        popup.classList.add('visible');

        const iconRect = icon.getBoundingClientRect();
        const popupRect = popup.getBoundingClientRect();

        let top = iconRect.top - popupRect.height - 6;
        if (top < 4) top = iconRect.bottom + 6;

        let left = iconRect.left;
        const maxLeft = window.innerWidth - popupRect.width - 8;
        if (left > maxLeft) left = maxLeft;
        if (left < 4) left = 4;

        const rightPanel = $('#right-panel');
        if (rightPanel) {
          const rpRect = rightPanel.getBoundingClientRect();
          popup.style.maxWidth = Math.max(150, rpRect.width - 16) + 'px';
        }

        popup.style.top = top + 'px';
        popup.style.left = left + 'px';
      }
      function scheduleHide() {
        hideTimeout = setTimeout(() => popup.classList.remove('visible'), 100);
      }

      // Make help icons keyboard-focusable so the tooltip text is reachable
      // without a mouse (a11y). Idempotent over the static .tooltip-icon set.
      for (const icon of document.querySelectorAll('.tooltip-icon')) {
        icon.setAttribute('tabindex', '0');
        icon.setAttribute('role', 'button');
        if (!icon.getAttribute('aria-label')) icon.setAttribute('aria-label', 'Help');
      }

      // Pointer + keyboard, via event delegation.
      document.addEventListener('mouseover', (e) => {
        const icon = e.target.closest('.tooltip-icon');
        if (icon) showFor(icon);
      });
      document.addEventListener('mouseout', (e) => {
        if (e.target.closest('.tooltip-icon')) scheduleHide();
      });
      document.addEventListener('focusin', (e) => {
        const icon = e.target.closest('.tooltip-icon');
        if (icon) showFor(icon);
      });
      document.addEventListener('focusout', (e) => {
        if (e.target.closest('.tooltip-icon')) scheduleHide();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') popup.classList.remove('visible');
      });
    }

    // ═══════════════════════════════════════════════════════════════
    //  CONTEXT MENU (§5.5)
    // ═══════════════════════════════════════════════════════════════
    function setupContextMenu() {
      const container = $('#queue-container');

      // The files the open menu acts on, by id: rows can move while it is open.
      let targetIds = [];
      const targetIndices = () => {
        const ids = new Set(targetIds);
        return queueData.flatMap((item, i) => ids.has(item.id) ? [i] : []);
      };

      // `row` is the row that was right-clicked, or -1 for none.
      function showContextMenu(x, y, row = -1) {
        // An empty list has nothing for the menu to act on.
        if (!queueData.length) return hideContextMenu();

        const targets = menuTargets(queueData, selectedRows, row);
        targetIds = targets.map(item => item.id);
        const view = menuView(queueData, targets);

        // Outline the row when it is not one of the ticked ones.
        queueBody.querySelector('tr[data-pointed]')?.removeAttribute('data-pointed');
        if (row >= 0 && !selectedRows.has(row)) queueBody.children[row]?.setAttribute('data-pointed', '');

        $('#ctx-header').textContent = view.header;
        $('#ctx-header').hidden = targets.length === 0;
        for (const [id, shown] of Object.entries(view.show)) {
          const el = $(`#${id}`);
          // Looking at a file is fine during a batch; changing the list is not.
          const disabled = listLocked() && id !== 'ctx-open-source' && id !== 'ctx-reveal-source';
          el.hidden = !shown;
          el.classList.toggle('disabled', disabled);
          el.setAttribute('aria-disabled', String(disabled));
          el.setAttribute('tabindex', disabled ? '-1' : '0');
        }

        for (const group of contextMenu.querySelectorAll('.ctx-group')) {
          group.hidden = !group.querySelector('.ctx-item:not([hidden])');
        }

        // Shown first: a hidden menu has no size to fit into the window.
        contextMenu.classList.add('visible');
        const place = menuPosition(x, y, contextMenu.offsetWidth, contextMenu.offsetHeight,
          window.innerWidth, window.innerHeight);
        contextMenu.style.left = place.left + 'px';
        contextMenu.style.top = place.top + 'px';

        // The menu takes the keys; no item is highlighted until one is chosen.
        contextMenu.focus();
      }

      function hideContextMenu() {
        contextMenu.classList.remove('visible');
      }

      container.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const tr = e.target.closest('#queue-body tr');
        showContextMenu(e.clientX, e.clientY, tr ? Number(tr.dataset.index) : -1);
      });

      // Keyboard activation: Shift+F10 or ContextMenu key
      container.addEventListener('keydown', (e) => {
        if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
          e.preventDefault();
          const rect = container.getBoundingClientRect();
          const tr = document.activeElement?.closest('#queue-body tr');
          showContextMenu(rect.left + rect.width / 2, rect.top + rect.height / 2,
            tr ? Number(tr.dataset.index) : -1);
        }
      });

      // The highlight follows the mouse, so it and the arrow keys never show two.
      contextMenu.addEventListener('mouseover', (e) => {
        const item = e.target.closest('.ctx-item');
        if (item) item.focus();
        else contextMenu.focus();
      });
      contextMenu.addEventListener('mouseleave', () => contextMenu.focus());

      // Runs after the item's own handler.
      contextMenu.addEventListener('click', (e) => {
        if (e.target.closest('.ctx-item')) hideContextMenu();
      });

      // Arrow navigation within the open menu
      contextMenu.addEventListener('keydown', (e) => {
        const items = [...contextMenu.querySelectorAll('.ctx-item:not(.disabled, [hidden])')];
        if (!items.length) return;
        const current = document.activeElement;
        const idx = items.indexOf(current);

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          items[idx < items.length - 1 ? idx + 1 : 0].focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          items[idx > 0 ? idx - 1 : items.length - 1].focus();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (current && current.classList.contains('ctx-item')) current.click();
        }
      });

      document.addEventListener('click', (e) => {
        if (!contextMenu.contains(e.target)) hideContextMenu();
      });

      // Re-queue selected
      $('#ctx-requeue-selected').addEventListener('click', async () => {
        if (listLocked() || targetIds.length === 0) return;
        try {
          await invoke('requeue_items', { indices: targetIndices() });
          await fetchQueue();
          renderQueue();
        } catch (e) {
          console.error('Requeue selected error:', e);
        }
      });

      // Re-queue all
      $('#ctx-requeue-all').addEventListener('click', async () => {
        if (listLocked()) return;
        try {
          await invoke('requeue_all');
          await fetchQueue();
          renderQueue();
        } catch (e) {
          console.error('Requeue all error:', e);
        }
      });

      // Remove selected
      $('#ctx-remove-selected').addEventListener('click', async () => {
        if (listLocked() || targetIds.length === 0) return;
        try {
          // Ticks stay with their files when rows above them go.
          const ticked = new Set([...selectedRows].map(i => queueData[i]?.id));
          await invoke('remove_queue_items', { indices: targetIndices() });
          await fetchQueue();
          selectedRows = new Set(queueData.flatMap((item, i) => ticked.has(item.id) ? [i] : []));
          renderQueue();
          syncSelectAll();
        } catch (e) {
          console.error('Remove selected error:', e);
        }
      });

      // Clear completed (Done only)
      $('#ctx-clear-completed').addEventListener('click', async () => {
        if (listLocked()) return;
        try {
          await invoke('clear_completed');
          selectedRows.clear();
          await fetchQueue();
          renderQueue();
          syncSelectAll();
        } catch (e) {
          console.error('Clear completed error:', e);
        }
      });

      // Clear all
      $('#ctx-clear-all').addEventListener('click', async () => {
        if (listLocked()) return;
        try {
          await invoke('clear_all_queue');
          queueData = [];
          selectedRows.clear();
          renderQueue();
          syncSelectAll();
        } catch (e) {
          console.error('Clear all error:', e);
        }
      });

      // Open source file
      $('#ctx-open-source').addEventListener('click', async () => {
        const [idx] = targetIndices();
        if (idx !== undefined) {
          try {
            await invoke('open_file', { path: queueData[idx].fullPath });
          } catch (e) {
            console.error('Open file error:', e);
          }
        }
      });

      // Reveal source in file manager
      $('#ctx-reveal-source').addEventListener('click', async () => {
        const [idx] = targetIndices();
        if (idx !== undefined) {
          try {
            await invoke('reveal_file', { path: queueData[idx].fullPath });
          } catch (e) {
            console.error('Reveal file error:', e);
          }
        }
      });

      // Repair MKV tags on selected files
      $('#ctx-repair-tags').addEventListener('click', async () => {
        if (listLocked() || targetIds.length === 0) return;
        const indices = targetIndices();
        try {
          const count = await invoke('repair_tags', { indices });
          if (count > 0) {
            await fetchQueue();
            renderQueue();
          }
        } catch (e) {
          console.error('Repair tags error:', e);
        }
      });

      // Deep repair MKV tags on selected files (packet scan)
      $('#ctx-deep-repair').addEventListener('click', async () => {
        if (listLocked() || targetIds.length === 0) return;
        const indices = targetIndices();
        try {
          const count = await invoke('deep_repair_tags', { indices });
          if (count > 0) {
            await fetchQueue();
            renderQueue();
          }
        } catch (e) {
          console.error('Deep repair tags error:', e);
        }
      });
    }

    const stopModal = $('#modal-stop-confirm');
    const stopConfirm = createStopConfirm(
      warning => {
        $('#stop-confirm-title').textContent = warning.title;
        $('#stop-confirm-body').textContent = warning.body;
        $('#stop-confirm-yes').textContent = warning.confirm;
        stopModal.classList.add('visible');
        trapFocusInModal(stopModal);
      },
      () => { releaseFocusTrap(stopModal); stopModal.classList.remove('visible'); },
    );

    // ═══════════════════════════════════════════════════════════════
    //  BOTTOM BAR BUTTONS (§12)
    // ═══════════════════════════════════════════════════════════════
    function setupBottomButtons() {
      btnStart.addEventListener('click', () => startBatch());
      btnCancelCur.addEventListener('click', async () => {
        const { skipIds } = buttons();
        if (!skipIds) {
          if (await stopConfirm.ask('skip')) invoke('cancel_current');
          return;
        }
        const current = skipIds.includes(queueData[currentEncodingIndex]?.id);
        if (await stopConfirm.ask('skipSelected', { count: skipIds.length, current, copying, ids: skipIds })) {
          invoke('skip_files', { ids: skipIds });
          untick(skipIds);
        }
      });
      btnCancelAll.addEventListener('click', async () => {
        if (!await stopConfirm.ask('cancel')) return;
        // The batch may end before this reaches it.
        batchWasCancelled = skipPostAction = true;
        invoke('cancel_all');
      });
      $('#stop-confirm-no').addEventListener('click', () => stopConfirm.answer(false));
      $('#stop-confirm-yes').addEventListener('click', () => stopConfirm.answer(true));
      btnPause.addEventListener('click', togglePause);
      $('#failure-ok').addEventListener('click', closeFailure);
      $('#failure-log').addEventListener('click', () => {
        closeFailure();
        const toggle = $('#bottom-panel-toggle');
        if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
      });

      // Browse output folder
      $('#btn-browse-output').addEventListener('click', async () => {
        try {
          const folder = await dialogOpen({ directory: true });
          if (folder) {
            txtOutputFolder.value = folder;
            scheduleConfigSave();
          }
        } catch (e) {
          console.error('Browse output error:', e);
        }
      });
    }

    function updateBatchButtons() {
      // Single pass over queueData for both button state and summary (#10)
      let hasPending = false;
      const counts = { pending: 0, done: 0, failed: 0, skipped: 0, cancelled: 0, encoding: 0, probing: 0 };
      for (let i = 0; i < queueData.length; i++) {
        const s = (queueData[i].status || 'pending').toLowerCase();
        if (s === 'pending') hasPending = true;
        if (counts.hasOwnProperty(s)) counts[s]++;
      }

      updateHdrModeNote();
      const selectedOption = selHdrMode.selectedOptions[0];
      const hdrIssue = selectedOption?.disabled ? selectedOption.title : '';
      const labels = waitingLabels(queueData, batchRunning || batchStarting
        ? { only: batchOnly !== null, ids: batchIds, cancelled: batchWasCancelled,
          canTake: item => hdrCanTake(item, selHdrMode.value, chkCompat.checked) } : null);
      labels.forEach((label, i) => {
        const text = label && queueBody.children[i]?.children[8]?.firstChild?.lastChild;
        if (text && text.textContent !== label) text.textContent = label;
      });
      const queued = labels.filter(label => label === 'Queued').length;

      const state = buttons();
      btnStart.textContent = state.startLabel;
      btnStart.disabled = !encoderDetectionDone || batchRunning || batchStarting || !state.startCount || state.reading || Boolean(hdrIssue);
      btnCancelCur.textContent = batchRunning ? state.skipLabel : 'Skip';
      btnCancelCur.disabled = !batchRunning || !state.canSkip;
      btnCancelAll.disabled = !batchRunning;
      btnPause.disabled = !batchRunning;
      // The bottom bar says so while paused. Between files its text is about a
      // file that is already over, so that is hidden too.
      const strip = $('#status-strip');
      strip.classList.toggle('is-paused', batchRunning && batchPaused);
      strip.classList.toggle('is-between', batchRunning && batchPaused && fileOver);

      // Why Start or Skip is greyed out. Only what the user can fix is marked.
      let reason = '', blocked = false;
      if (batchRunning) {
        if (state.skipIds?.length === 0) reason = 'None of the ticked files can be skipped.';
        else if (!state.canSkip) reason = 'Paused between files. Resume to carry on.';
      } else if (batchStarting) {
        reason = 'Starting batch…';
      } else if (!encoderDetectionDone) {
        reason = 'Waiting for encoder detection…';
      } else if (state.reading) {
        reason = 'Still reading the ticked files…';
      } else if (!state.startCount && selectedRows.size) {
        [reason, blocked] = ['No ticked file is ready. Re-queue them, or untick all.', true];
      } else if (!state.startCount) {
        if (queueData.length && !hasPending) reason = 'No files are ready to start.';
      } else if (hdrIssue) {
        [reason, blocked] = [`${selectedOption.textContent.trim()}: ${hdrIssue}`, true];
      }
      actionReason.textContent = reason;
      actionReason.classList.toggle('blocked', blocked);

      // Queue summary (same pass data)
      const total = queueData.length;
      if (total === 0) {
        queueSummary.textContent = '';
        return;
      }
      const parts = [];
      if (counts.pending > queued) parts.push(`${counts.pending - queued} ready`);
      if (queued > 0)           parts.push(`${queued} queued`);
      if (counts.encoding > 0)  parts.push(`${counts.encoding} encoding`);
      if (counts.probing > 0)   parts.push(`${counts.probing} probing`);
      if (counts.done > 0)      parts.push(`${counts.done} done`);
      if (counts.failed > 0)    parts.push(`${counts.failed} failed`);
      if (counts.skipped > 0)   parts.push(`${counts.skipped} skipped`);
      if (counts.cancelled > 0) parts.push(`${counts.cancelled} cancelled`);
      queueSummary.textContent = `(${total} - ${parts.join(', ')})`;
    }

    // ── Start batch (§10.1) ──
    async function startBatch(autoContinue = false, skipPreflight = false, followOn = null) {
      // One at a time: a second start would replace the first one's chosen files.
      if (startAsking) return;
      startAsking = true;
      let waiting = false;
      try {
        waiting = await askThenStart(autoContinue, skipPreflight, followOn);
      } finally {
        startAsking = waiting;
      }
    }

    // True if it leaves a question open, whose buttons finish the job.
    async function askThenStart(autoContinue, skipPreflight, followOn) {
      // Read the ticks now: the questions that follow leave time to change them.
      pendingOnly = autoContinue ? followOn : buttons().startOnly;
      pendingWhole = autoContinue;
      const allowed = await destructiveGate({
        deleteSource: chkDeleteSource.checked,
        replaceSource: getOutputMode() === 'replace',
        autoContinue,
      }, showDeleteConfirm);
      if (!allowed) return;

      // Pre-flight DV/HDR10+ check
      if (!skipPreflight) {
        try {
          const warnings = await invoke('preflight_check', { only: pendingOnly });
          if (warnings && warnings.length > 0) {
            const action = await showPreflightModal(warnings);
            if (action === 'cancel') return;
            // action === 'continue': fall through
          }
        } catch (e) {
          console.error('Preflight check error:', e);
        }
      }

      // Check for unknown/empty codecs in pending items
      const knownCodecs = ['h264', 'hevc', 'h265', 'av1', 'mpeg2video', 'mpeg4', 'vc1',
        'vp8', 'vp9', 'prores', 'theora', 'gif', 'apng', 'mjpeg', 'webp',
        'msmpeg4v3', 'msmpeg4v2', 'wmv3', 'wmv2', 'wmv1', 'flv1', 'rv40', 'rv30'];
      const unknownFiles = queueData.filter(item => {
        if ((item.status || '').toLowerCase() !== 'pending') return false;
        if (pendingOnly && !pendingOnly.includes(item.id)) return false;
        const codec = (item.videoCodec || '').toLowerCase();
        return !codec || !knownCodecs.includes(codec);
      });

      if (unknownFiles.length > 0) {
        const names = unknownFiles.slice(0, 10).map(f => f.fileName);
        let body = names.join('\n');
        if (unknownFiles.length > 10) body += `\n...and ${unknownFiles.length - 10} more`;
        const target = chkCompat.checked ? 'H.264/MP4' : 'HEVC/MKV';
        body += `\n\nThese files will be converted to ${target}.`;
        $('#unknown-codec-body').textContent = body;
        $('#unknown-codec-body').style.whiteSpace = 'pre-line';
        const ucModal = $('#modal-unknown-codec');
        ucModal.classList.add('visible');
        trapFocusInModal(ucModal);
        return true;
      }

      doStartBatch();
    }

    async function doStartBatch() {
      batchStarting = true;
      batchOnly = pendingWhole ? null : pendingOnly;
      batchIds = new Set(pendingOnly ?? queueData
        .filter(item => (item.status || '').toLowerCase() === 'pending').map(item => item.id));
      updateBatchButtons();
      try {
        await invoke('start_batch', {
          only: pendingOnly,
          settings: {
            outputFolder: txtOutputFolder.value,
            outputMode: getOutputMode(),
            outputContainer: 'auto',
            targetBitrate: parseFloat(numBitrate.value) || 4,
            peakMultiplier: getCurrentPeakMultiplier(),
            qpI: parseInt(numQpI.value, 10) || 20,
            qpP: parseInt(numQpP.value, 10) || 22,
            crf: parseInt(numCrf.value, 10) || 20,
            rateControlMode: getCurrentRcMode(),
            pixFmt: selHdrMode.value === 'sdr' ? 'yuv420p' : 'p010le',
            hdrMode: selHdrMode.value,
            preserveHdr: selHdrMode.value !== 'sdr',
            precisionMode: chkPrecision.checked,
              hardwareDecoding: chkHardwareDecoding.checked,
              gpu: selGpu.value,
              preserveHdr10plus: selHdrMode.value === 'hdr10plus',
            compatibilityMode: chkCompat.checked,
            preserveAv1: chkPreserveAv1.checked,
            threads: parseInt(numThreads.value, 10) || 0,
            lowPriority: chkLowPriority.checked,
            overwrite: chkOverwrite.checked,
            deleteSource: chkDeleteSource.checked,
            saveLog: chkSaveLog.checked,
            showToast: chkToast.checked,
            postAction: selPostAction.value,
            postCountdown: parseInt(numCountdown.value, 10) || 0,
            forceLocal: chkForceLocal.checked,
            tempFilesLocation: selTempLocation.value,
            customTempDirectory: txtCustomTemp.value,
          }
        });
      } catch (e) {
        const errMsg = typeof e === 'string' ? e : (e.message || JSON.stringify(e));
        appendLog('ERROR: ' + errMsg);
        jobStatus.textContent = 'Error: ' + errMsg;
        // On success this lasts until the batch reports that it has started.
        batchStarting = false;
        updateBatchButtons();
      }
    }

    // ── Pause / Resume (§10.5) ──
    async function togglePause() {
      try {
        const paused = await invoke('toggle_pause');
        btnPause.textContent = paused ? 'Resume' : 'Pause';
        batchPaused = paused;
        updateBatchButtons();
      } catch (e) {
        console.error('Toggle pause error:', e);
      }
    }

    // ═══════════════════════════════════════════════════════════════
    //  ACCESSIBILITY HELPERS
    // ═══════════════════════════════════════════════════════════════

    function announceStatus(text) {
      if (liveStatus) liveStatus.textContent = text;
    }

    let previouslyFocusedElement = null;

    function trapFocusInModal(modalEl) {
      // Avoid stacking a second keydown handler if this modal is re-opened
      // while already trapped (e.g. the ffmpeg-missing retry path).
      if (modalEl._trapHandler) modalEl.removeEventListener('keydown', modalEl._trapHandler);
      previouslyFocusedElement = document.activeElement;
      const focusables = modalEl.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length > 0) focusables[0].focus();

      modalEl._trapHandler = (e) => {
        if (e.key !== 'Tab') return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus(); }
        } else {
          if (document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      modalEl.addEventListener('keydown', modalEl._trapHandler);
    }

    function releaseFocusTrap(modalEl) {
      if (modalEl._trapHandler) {
        modalEl.removeEventListener('keydown', modalEl._trapHandler);
        delete modalEl._trapHandler;
      }
      if (previouslyFocusedElement && previouslyFocusedElement.focus) {
        previouslyFocusedElement.focus();
        previouslyFocusedElement = null;
      }
    }

    // ═══════════════════════════════════════════════════════════════
    //  MODAL DIALOGS
    // ═══════════════════════════════════════════════════════════════
    function setupModalButtons() {
      const hdrHelpModal = $('#modal-hdr-help');
      $('#btn-hdr-help').addEventListener('click', () => {
        hdrHelpModal.classList.add('visible');
        trapFocusInModal(hdrHelpModal);
      });
      $('#hdr-help-close').addEventListener('click', () => {
        releaseFocusTrap(hdrHelpModal);
        hdrHelpModal.classList.remove('visible');
      });

      // Overwrite prompt (§7.3)
      $('#ow-yes').addEventListener('click', () => {
        invoke('respond_overwrite', { response: 'yes' });
        releaseFocusTrap($('#modal-overwrite'));
        $('#modal-overwrite').classList.remove('visible');
      });
      $('#ow-no').addEventListener('click', () => {
        invoke('respond_overwrite', { response: 'no' });
        releaseFocusTrap($('#modal-overwrite'));
        $('#modal-overwrite').classList.remove('visible');
      });
      $('#ow-always').addEventListener('click', () => {
        invoke('respond_overwrite', { response: 'always' });
        releaseFocusTrap($('#modal-overwrite'));
        $('#modal-overwrite').classList.remove('visible');
      });

	  // Unknown codec modal
      $('#uc-continue').addEventListener('click', () => {
        releaseFocusTrap($('#modal-unknown-codec'));
        $('#modal-unknown-codec').classList.remove('visible');
        startAsking = false;
        doStartBatch();
      });
      $('#uc-cancel').addEventListener('click', () => {
        releaseFocusTrap($('#modal-unknown-codec'));
        $('#modal-unknown-codec').classList.remove('visible');
        startAsking = false;
      });

      // Fallback prompt (§10.6)
      $('#fb-yes').addEventListener('click', () => {
        invoke('respond_fallback', { response: 'yes' });
        releaseFocusTrap($('#modal-fallback'));
        $('#modal-fallback').classList.remove('visible');
      });
      $('#fb-no').addEventListener('click', () => {
        invoke('respond_fallback', { response: 'no' });
        releaseFocusTrap($('#modal-fallback'));
        $('#modal-fallback').classList.remove('visible');
      });

      // Delete-source confirmation
      // Handled via promise below

      // Countdown cancel
      $('#cd-cancel').addEventListener('click', () => {
        clearCountdownTimer();
        releaseFocusTrap($('#modal-countdown'));
        $('#modal-countdown').classList.remove('visible');
      });

      // Global Escape key handler for modals and context menu
      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;

        // Close context menu first
        if (contextMenu.classList.contains('visible')) {
          contextMenu.classList.remove('visible');
          // Shift+F10 is heard on the list, so the focus goes back there.
          $('#queue-container').focus();
          e.preventDefault();
          return;
        }

        // Find the topmost visible modal
        const modals = document.querySelectorAll('.modal-overlay.visible');
        if (modals.length === 0) return;
        const modal = modals[modals.length - 1];
        e.preventDefault();

        switch (modal.id) {
          case 'modal-overwrite':
            invoke('respond_overwrite', { response: 'no' });
            releaseFocusTrap(modal);
            modal.classList.remove('visible');
            break;
          case 'modal-fallback':
            invoke('respond_fallback', { response: 'no' });
            releaseFocusTrap(modal);
            modal.classList.remove('visible');
            break;
          case 'modal-stop-confirm':
            $('#stop-confirm-no').click();
            break;
          case 'modal-delete-confirm':
            $('#dc-no').click();
            break;
          case 'modal-preflight':
            $('#pf-cancel').click();
            break;
          case 'modal-countdown':
            $('#cd-cancel').click();
            break;
          case 'modal-ffmpeg-missing':
            $('#ffmpeg-dl-no').click();
            break;
          case 'modal-unknown-codec':
            $('#uc-cancel').click();
            break;
          default:
            releaseFocusTrap(modal);
            modal.classList.remove('visible');
        }
      });
    }

    // ── Delete-source confirmation (returns promise) ──
    function showDeleteConfirm(warning) {
      return new Promise((resolve) => {
        const modal = $('#modal-delete-confirm');
        $('#modal-delete-title').textContent = warning.title;
        modal.querySelector('.modal-body').textContent = warning.body;
        modal.classList.add('visible');
        trapFocusInModal(modal);
        const yesBtn = $('#dc-yes');
        const noBtn = $('#dc-no');
        function cleanup() {
          releaseFocusTrap(modal);
          modal.classList.remove('visible');
          yesBtn.removeEventListener('click', onYes);
          noBtn.removeEventListener('click', onNo);
        }
        function onYes() { cleanup(); resolve(true); }
        function onNo()  { cleanup(); resolve(false); }
        yesBtn.addEventListener('click', onYes);
        noBtn.addEventListener('click', onNo);
        // A stray Enter must not confirm.
        noBtn.focus();
      });
    }

    function showPreflightModal(warnings) {
      return new Promise((resolve) => {
        const modal = $('#modal-preflight');
        const tbody = $('#preflight-table-body');
        tbody.innerHTML = '';

        for (const w of warnings) {
          const tr = document.createElement('tr');
          for (const text of [w.fileName, w.sourceType, w.actualOutcome]) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
        }

        modal.classList.add('visible');
        trapFocusInModal(modal);
        function cleanup() {
          releaseFocusTrap(modal);
          modal.classList.remove('visible');
          $('#pf-continue').removeEventListener('click', onCont);
          $('#pf-cancel').removeEventListener('click', onCancel);
        }
        function onCont()   { cleanup(); resolve('continue'); }
        function onCancel() { cleanup(); resolve('cancel'); }
        $('#pf-continue').addEventListener('click', onCont);
        $('#pf-cancel').addEventListener('click', onCancel);
      });
    }

    // ── Post-batch countdown (§7.6) ──
    let countdownInterval = null;

    function startCountdown(action, seconds) {
      if (seconds <= 0) {
        executePostAction(action);
        return;
      }
      let remaining = seconds;
      const modal = $('#modal-countdown');
      const body = $('#countdown-body');
      const valueEl = $('#countdown-value');
      body.textContent = '';
      const s1 = document.createElement('strong');
      s1.textContent = action;
      const s2 = document.createElement('strong');
      s2.id = 'countdown-value';
      s2.textContent = remaining;
      body.append(s1, ' in ', s2, ' seconds...');
      modal.classList.add('visible');
      trapFocusInModal(modal);

      countdownInterval = setInterval(() => {
        remaining--;
        const v = modal.querySelector('#countdown-value');
        if (v) v.textContent = remaining;
        if (remaining <= 0) {
          clearCountdownTimer();
          modal.classList.remove('visible');
          executePostAction(action);
        }
      }, 1000);
    }

    function clearCountdownTimer() {
      if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
      }
    }

    async function executePostAction(action) {
      try {
        const command = action === 'Custom Command' ? txtCustomCmd.value : null;
        if (command !== null) appendLog(`[post-batch] Running custom command: ${command}`);
        await invoke('execute_post_batch_action', { action, command });
      } catch (e) {
        appendLog(`[post-batch] Error: ${e}`);
      }
    }

    // ── Format seconds as HH:MM:SS ──
    function formatDuration(secs) {
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = Math.floor(secs % 60);
      if (h > 0) return `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
      return `${m}:${String(s).padStart(2,'0')}`;
    }

    function formatEta(secs) {
      if (!isFinite(secs) || secs < 0) return '';
      const s = Math.round(secs);
      if (s < 60) return `${s}s`;
      const m = Math.floor(s / 60);
      const rs = s % 60;
      if (m < 60) return `${m}m ${String(rs).padStart(2,'0')}s`;
      const h = Math.floor(m / 60);
      const rm = m % 60;
      return `${h}h ${String(rm).padStart(2,'0')}m`;
    }

    // ═══════════════════════════════════════════════════════════════
    //  TAURI EVENT LISTENERS
    // ═══════════════════════════════════════════════════════════════

    // Tauri close requests can be cancelled synchronously so we can show a
    // normal in-app dialog, then wait for the backend's cancellation cleanup.
    function setupCloseProtection() {
      const appWindow = window.__TAURI__?.window?.getCurrentWindow?.();
      if (!appWindow?.onCloseRequested) {
        window.addEventListener('beforeunload', (event) => {
          if (batchRunning || batchStarting) { event.preventDefault(); event.returnValue = ''; }
        });
        return;
      }
      let closing = false;
      const modal = $('#modal-close-encoding');
      const hide = () => { releaseFocusTrap(modal); modal.classList.remove('visible'); };
      $('#close-encoding-cancel').addEventListener('click', hide);
      $('#close-encoding-anyway').addEventListener('click', async () => {
        if (closing) return;
        closing = true;
        batchWasCancelled = true;
        $('#close-encoding-body').textContent = 'Cancelling and cleaning up partial output before closing…';
        $('#close-encoding-anyway').disabled = true;
        try {
          // A start request may still be setting up the backend batch state.
          // Wait for it so cancel_all cannot be reset by start_batch afterward.
          while (batchStarting) {
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          await invoke('cancel_all');
          // A pending prompt can otherwise hold the encode task open.
          await Promise.allSettled([
            invoke('respond_overwrite', { response: 'cancel' }),
            invoke('respond_fallback', { response: 'no' })
          ]);
          while (await invoke('is_batch_running')) {
            await new Promise(resolve => setTimeout(resolve, 200));
          }
          await appWindow.destroy();
        } catch (error) {
          closing = false;
          $('#close-encoding-anyway').disabled = false;
          $('#close-encoding-body').textContent = `Could not safely finish cancellation: ${error}`;
        }
      });
      appWindow.onCloseRequested(event => {
        if (!batchRunning && !batchStarting) {
          // Tauri closes the window after this callback returns. That path
          // uses the destroy permission even for an ordinary titlebar X.
          return;
        }
        event.preventDefault();
        if (!modal.classList.contains('visible')) {
          modal.classList.add('visible');
          trapFocusInModal(modal);
        }
      }).catch(error => {
        console.warn('Close warning unavailable:', error);
        window.addEventListener('beforeunload', event => {
          if (batchRunning || batchStarting) { event.preventDefault(); event.returnValue = ''; }
        });
      });
    }

    function listenTauriEvents() {
      // Encoder detection complete
      listen('encoder-detection-done', async () => {
        encoderDetectionDone = true;
        try {
          const [ve] = await invoke('get_detected_encoders');
          videoEncoders = ve;
          window.encoderCache?.save(ve);
          updateEncoderSummary();
        } catch (e) {
          encoderSummary.textContent = 'Encoder detection failed';
        }
        if (chkPrecision.checked) applyPrecisionMode();
        updateRcModeVisibility();
        updateBatchButtons();
      });

      // ffmpeg not found - prompt to download
      listen('ffmpeg-missing', () => {
        encoderSummary.textContent = 'ffmpeg not found';
        const modal = document.querySelector('#modal-ffmpeg-missing');
        const body = document.querySelector('#ffmpeg-missing-body');
        modal.classList.add('visible');
        trapFocusInModal(modal);

        document.querySelector('#ffmpeg-dl-yes').onclick = async () => {
          releaseFocusTrap(modal);
          modal.classList.remove('visible');
          encoderSummary.textContent = 'Downloading ffmpeg...';
          try {
            await invoke('download_ffmpeg');
          } catch (e) {
            encoderSummary.textContent = 'Download failed: ' + e;
            body.textContent = 'Download failed: ' + e + '. You can install ffmpeg manually and restart the app.';
            modal.classList.add('visible');
            trapFocusInModal(modal);
          }
        };

        document.querySelector('#ffmpeg-dl-no').onclick = () => {
          releaseFocusTrap(modal);
          modal.classList.remove('visible');
          encoderSummary.textContent = 'ffmpeg not found - install ffmpeg and restart';
        };
      });

      // Download progress updates
      listen('ffmpeg-download-progress', (event) => {
        encoderSummary.textContent = event.payload;
      });

      // Log messages
      // Ask for the start-up lines only once something is listening for them.
      listen('log', (event) => {
        failureLog.line(event.payload);
        appendLog(event.payload);
      }).then(() => invoke('attach_log_listener')).catch(console.warn);

      // ffmpeg stderr lines
      listen('ffmpeg-stderr', (event) => {
        appendLog(event.payload);
      });

      // Stage percentages describe only the current operation, never the whole job.
      let processingStage = '';
      listen('processing-stage', (event) => {
        const { stage, message, percent } = event.payload;
        if (stage === 'encoding' && processingStage !== 'encoding') fileEncodeStart = performance.now();
        processingStage = stage;
        const terminal = ['failed', 'cancelled', 'complete'].includes(stage);
        const measured = Number.isFinite(percent);
        progressBarContainer?.classList.toggle('is-indeterminate', !measured && !terminal);
        progressBarContainer?.setAttribute('aria-label', message);
        if (measured) {
          progressBar.style.width = percent.toFixed(1) + '%';
          progressBarContainer?.setAttribute('aria-valuenow', Math.round(percent));
        } else {
          progressBarContainer?.removeAttribute('aria-valuenow');
          progressBar.style.width = '0%';
        }
        jobStatus.textContent = ({preparing:'Preparing video', encoding:'Encoding video', reinserting:'Reinserting HDR metadata', finalizing:'Finalizing output', failed:'Processing failed', cancelled:'Cancelled', complete:'Completed'})[stage] || 'Processing video';
        jobProgressText.textContent = message + (measured ? ` (${percent.toFixed(0)}%)` : '');
        jobProgressText.className = 'status-strip-progress is-message';
        document.title = `${jobStatus.textContent} - ${defaultTitle}`;
        announceStatus(message);
      });

      // Per-file progress (duration-based)
      listen('file-progress', (event) => {
        const { percent, timeSecs, totalSecs, pass } = event.payload;
        progressBarContainer?.classList.remove('is-indeterminate');
        progressBarContainer?.setAttribute('aria-label', 'Video encoding progress');
        jobStatus.textContent = 'Encoding video';
        progressBar.style.width = percent.toFixed(1) + '%';
        if (progressBarContainer) progressBarContainer.setAttribute('aria-valuenow', Math.round(percent));
        const elapsed = formatDuration(timeSecs);
        const total = formatDuration(totalSecs);
        const passLabel = pass ? ` - Pass ${pass.current}/${pass.total}` : '';

        // ETA: wall-clock elapsed vs media time progress
        let etaLabel = '';
        if (fileEncodeStart > 0 && timeSecs > 1) {
          const wallElapsed = (performance.now() - fileEncodeStart) / 1000;
          const speed = timeSecs / wallElapsed;
          if (speed > 0) {
            const remaining = (totalSecs - timeSecs) / speed;
            const formatted = formatEta(remaining);
            if (formatted) etaLabel = ` - ETA ${formatted}`;
          }
        }

        jobProgressText.className = 'status-strip-progress';
        jobProgressText.textContent = `${elapsed} / ${total} (${percent.toFixed(0)}%)${passLabel}${etaLabel}`;

        // Title bar: show percentage, file count, and ETA
        if (batchTotalFiles > 0) {
          const overallPct = Math.round(((batchCurrentFile - 1) / batchTotalFiles) * 100 + (1 / batchTotalFiles) * percent);
          const etaShort = etaLabel ? etaLabel.replace(' - ', ' ') : '';
          document.title = `[${overallPct}%] ${batchCurrentFile}/${batchTotalFiles}${etaShort} - ${defaultTitle}`;
        }
        // Interpolate into overall batch bar
        if (batchTotalFiles > 0) {
          const completedPct = ((batchCurrentFile - 1) / batchTotalFiles) * 100;
          const filePortion = (1 / batchTotalFiles) * percent;
          batchProgressBar.style.width = (completedPct + filePortion).toFixed(1) + '%';
          if (batchProgressBarContainer) batchProgressBarContainer.setAttribute('aria-valuenow', Math.round(completedPct + filePortion));
        }
        // Advance green fill on the currently-encoding queue row (by cached index)
        if (currentEncodingIndex >= 0) {
          const encodingRow = queueBody.children[currentEncodingIndex];
          if (encodingRow) {
            currentEncodeProgress = percent.toFixed(1) + '%';
            encodingRow.style.setProperty('--encode-progress', currentEncodeProgress);
          }
        }
      });

      // Queue item updated (status change) - patch only the affected row
      // instead of walking the entire queue table. Also tracks the currently-
      // encoding row index so the file-progress listener can skip querySelector.
      listen('queue-item-updated', (event) => {
        let [index, status, id] = event.payload;
        if (id && queueData[index]?.id !== id) {
          index = queueData.findIndex(item => item.id === id);
          if (index < 0) { scheduleQueueRefresh(); return; }
        }
        if (index >= 0 && index < queueData.length) {
          queueData[index].status = status;
          failureLog.status(queueData[index].id, status);
        }
        const statusLower = (status || 'pending').toLowerCase();
        // The stop is reported as a cancel before it is known to be a Skip.
        if (statusLower === 'skipped' && jobStatus.textContent === 'Cancelled') {
          jobStatus.textContent = jobProgressText.textContent = 'Skipped';
        }
        // Track the currently-encoding row for file-progress
        if (statusLower === 'encoding') {
          currentEncodingIndex = index;
          stopConfirm.encoding(queueData[index]?.id);
        } else if (currentEncodingIndex === index) {
          currentEncodingIndex = -1;
          fileOver = true;
          stopConfirm.fileChanged();
        }
        // Patch the single row if it exists; fall back to full render if row count mismatches
        const tr = queueBody.children[index];
        if (tr && queueBody.children.length === queueData.length) {
          const wantClass = `status-${statusLower}` + (selectedRows.has(index) ? ' selected' : '');
          if (tr.className !== wantClass) {
            tr.className = wantClass;
            tr.style.removeProperty('--encode-progress');
          }
          const c8 = tr.children[8];
          const badge = c8 && c8.firstChild;
          if (badge) {
            const icon = STATUS_ICONS[statusLower] || '';
            badge.innerHTML = '';
            if (icon) {
              const iconSpan = document.createElement('span');
              iconSpan.className = 'status-icon';
              iconSpan.innerHTML = icon;
              badge.appendChild(iconSpan);
            }
            badge.appendChild(document.createTextNode(status || 'Pending'));
            tr.dataset.status = statusLower;
          }
          markRowFailure(tr, queueData[index]);
        } else {
          renderQueue();
        }
        updateBatchButtons();
      });

      // Queue item probed - the backend emits the full post-probe row as
      // payload (#3c), so we patch queueData[index] in place and schedule
      // a debounced render instead of refetching the whole queue. This
      // keeps the probe storm on large queues (~15k files) off the IPC
      // critical path: no get_queue clone, no ~6.5 MB JSON round trip per
      // probe event. renderQueue() is already a differential update, so
      // the DOM cost is bounded to cells that actually changed.
      listen('queue-item-probed', (event) => {
        let [index, item] = event.payload;
        if (item.id && queueData[index]?.id !== item.id) index = queueData.findIndex(entry => entry.id === item.id);
        if (index < 0 || index >= queueData.length) {
          // Index out of sync with frontend state — fall back to a full
          // refresh so we don't silently desync.
          scheduleQueueRefresh();
          return;
        }
        queueData[index] = item;
        scheduleQueueRender();
      });

      // Batch started
      listen('batch-started', () => {
        contextMenu.classList.remove('visible');
        batchHadFailures = false;
        batchRunning = true;
        batchStarting = false;
        batchPaused = fileOver = copying = false;
        batchNumber++;
        batchWasCancelled = false;
        skipPostAction = false;
        // A countdown from the batch before must not run during this one.
        if ($('#modal-countdown').classList.contains('visible')) $('#cd-cancel').click();
        for (const radio of radioOutputMode) radio.disabled = true;
        btnPause.textContent = 'Pause';
        jobStatus.textContent = 'Encoding...';
        announceStatus('Encoding started');
        document.querySelector('#bottom-panel')?.classList.add('is-encoding');
        updateBatchButtons();
      });

      // Batch progress (file count)
      listen('batch-progress', (event) => {
        stopConfirm.fileChanged();
        failureLog.nextFile();
        batchPaused = fileOver = copying = false;
        updateBatchButtons();
        const { current, total } = event.payload;
        batchCurrentFile = current;
        batchTotalFiles = total;
        fileEncodeStart = 0;
        processingStage = '';
        jobStatus.textContent = `Preparing file ${current} of ${total}`;
        announceStatus(`Preparing file ${current} of ${total}`);
        // Reset per-file progress bar when a new file starts
        progressBar.style.width = '0%';
        progressBarContainer?.classList.add('is-indeterminate');
        progressBarContainer?.removeAttribute('aria-valuenow');
        jobProgressText.textContent = 'Preparing video...';
        jobProgressText.className = 'status-strip-progress is-message';
        // Update overall batch progress bar (completed files only)
        const batchPct = total > 0 ? ((current - 1) / total) * 100 : 0;
        batchProgressBar.style.width = batchPct + '%';
        if (batchProgressBarContainer) batchProgressBarContainer.setAttribute('aria-valuenow', Math.round(batchPct));
      });

      // Batch status label (current file name)
      listen('batch-status', (event) => {
        jobFile.textContent = event.payload;
        jobFile.title = event.payload;
        announceStatus(event.payload);
      });

      // Batch command label
      listen('batch-command', (event) => {
        statusCmd.textContent = event.payload;
        statusCmd.title = event.payload;
      });

      // Wave progress (Phase 3)
      listen('wave-progress', (event) => {
        // A network copy has moved to another file: a Skip question is stale.
        stopConfirm.fileChanged();
        // The file being copied can be skipped, so this is not "between files".
        copying = true;
        fileOver = false;
        updateBatchButtons();
        const { wave, totalWaves, fileInWave, waveSize } = event.payload;
        if (totalWaves > 0) {
          jobStatus.textContent = `Wave ${wave}/${totalWaves} [${fileInWave}/${waveSize} files] - Copying from the network`;
        }
      });

      // Wave status (Phase 3)
      listen('wave-status', (event) => {
        jobStatus.textContent = event.payload;
      });

      // Batch finished
      listen('batch-finished', async (event) => {
        // Cancel was being asked about: do not start on newly added files.
        if (stopConfirm.batchEnded()) batchWasCancelled = skipPostAction = true;
        batchHadFailures = Number(event.payload.failed) > 0;
        batchRunning = false;
        batchStarting = false;
        contextMenu.classList.remove('visible');
        for (const radio of radioOutputMode) radio.disabled = false;
        document.querySelector('#bottom-panel')?.classList.remove('is-encoding');
        currentEncodingIndex = -1;
        fileEncodeStart = 0;
        document.title = defaultTitle;
        btnPause.textContent = 'Pause';
        jobStatus.textContent = 'No job running';
        processingStage = '';
        progressBarContainer?.classList.remove('is-indeterminate');
        progressBarContainer?.setAttribute('aria-label', 'File encoding progress');
        statusCmd.textContent = '';
        jobFile.textContent = '';
        jobProgressText.textContent = '';
		currentEncodeProgress = '';
        progressBar.style.width = '0%';
        batchProgressBar.style.width = '0%';
        if (progressBarContainer) progressBarContainer.setAttribute('aria-valuenow', 0);
        if (batchProgressBarContainer) batchProgressBarContainer.setAttribute('aria-valuenow', 0);
        announceStatus('Batch finished');
        updateBatchButtons();

        // Auto-clear completed items if enabled
        if (chkAutoClear.checked) {
          try {
            await invoke('clear_completed');
          } catch (e) {
            console.warn('Auto-clear failed:', e);
          }
        }

        // Re-fetch queue (statuses may not be synced yet - queue-sync-complete
        // fires after the backend writes final statuses to the shared queue).
        selectedRows.clear();
        await fetchQueue();
        renderQueue();
        syncSelectAll();
      });

      // Queue sync complete — the backend syncs queue statuses after
      // batch-finished fires. Re-fetch to pick up the authoritative state,
      // then auto-continue if new files were added during the batch.
      listen('queue-sync-complete', async () => {
        await fetchQueue();
        renderQueue();
        const finished = batchNumber;
        const added = new Set(queueData.map(item => item.id));
        await intake.settled(fetchQueue);
        if (finished !== batchNumber) return;
        renderQueue();

        // Auto-continue: if new files were added during the batch, start another.
        // Check batchWasCancelled BEFORE clearing it so a user cancel actually
        // prevents auto-continue.
        if (!batchRunning && !batchStarting && !batchWasCancelled && !batchHadFailures && !batchOnly) {
          const pending = queueData.filter(i => (i.status || '').toLowerCase() === 'pending');
          // A file added since then waits for Start, which asks before deleting.
          // Files that cannot take the HDR choice are left, and Start then says why.
          const able = pending.filter(i => hdrCanTake(i, selHdrMode.value, chkCompat.checked));
          if (able.length && able.every(i => added.has(i.id))) {
            startBatch(true, true, able.length === pending.length ? null : able.map(i => i.id));
          }
        }
        batchWasCancelled = false;
      });

      // The file was skipped while its question was still on screen.
      listen('prompt-closed', () => {
        for (const modal of [$('#modal-fallback'), $('#modal-overwrite')]) {
          if (!modal.classList.contains('visible')) continue;
          releaseFocusTrap(modal);
          modal.classList.remove('visible');
        }
      });

      // Overwrite prompt from backend
      listen('overwrite-prompt', (event) => {
        stopConfirm.interrupted();
        contextMenu.classList.remove('visible');
        const filename = event.payload;
        $('#overwrite-body').textContent = `Output file already exists:\n${filename}\n\nOverwrite?`;
        const owModal = $('#modal-overwrite');
        owModal.classList.add('visible');
        trapFocusInModal(owModal);
        $('#ow-no').focus();
      });

      // Fallback prompt from backend
      listen('fallback-prompt', (event) => {
        stopConfirm.interrupted();
        contextMenu.classList.remove('visible');
        const filename = event.payload;
        $('#fallback-body').textContent =
          `Hardware encoder failed for "${filename}".\nFall back to software encoding for this file and continue?`;
        const fbModal = $('#modal-fallback');
        fbModal.classList.add('visible');
        trapFocusInModal(fbModal);
        $('#fb-no').focus();
      });

      // Toast notification (§7.7)
      listen('toast', async (event) => {
        try {
          // Tauri v2 notification plugin
          const permitted = await invoke('plugin:notification|is_permission_granted');
          if (!permitted) {
            await invoke('plugin:notification|request_permission');
          }
          await invoke('plugin:notification|notify', {
            options: { title: 'Video Transcoder', body: event.payload },
          });
        } catch (e) {
          console.warn('Notification error:', e);
        }
      });

      // Post-batch action (§7.6)
      listen('post-batch', async (event) => {
        const { action, countdown } = event.payload;
        // Its own flag: the queue sync that arrives first clears the other one.
        if (skipPostAction) return appendLog('[post-batch] Skipped: cancelling had been asked for.');
        // Files added during the batch start next, and the action follows
        // that batch. Files still being added or analyzed count too, and the
        // queue may not have been synced yet, so fetch it.
        const finished = batchNumber;
        await intake.settled(fetchQueue);
        if (finished !== batchNumber) return;
        // Files left out of a chosen batch are not waiting for anything.
        const pending = batchOnly ? [] : queueData.filter(i => (i.status || '').toLowerCase() === 'pending');
        // Nor are files that cannot take the HDR mode: no batch will start them.
        const waiting = pending.some(i => hdrCanTake(i, selHdrMode.value, chkCompat.checked));
        const held = pending.length > 0 && !waiting;
        if (skipPostAction || batchRunning || batchStarting) return;
        if (waiting && !batchHadFailures) return;
        if (held) appendLog('[post-batch] Some files were not converted: they cannot use the chosen HDR mode.');
        startCountdown(action, countdown);
      });
    }

