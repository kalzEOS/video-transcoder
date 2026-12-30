// The "Smooth animations" switch in Settings. It applies from the next start.
(() => {
  const { invoke } = window.__TAURI__.core;
  const row = document.querySelector('#row-gpu-drawing');
  const box = document.querySelector('#chk-gpu-drawing');

  // Tell the app that the window really drew: two frames, then a moment more.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setTimeout(() => invoke('gpu_drawing_ready').catch(console.warn), 1000);
  }));

  invoke('get_gpu_drawing').then((on) => {
    if (typeof on !== 'boolean') return; // not offered on this system
    box.checked = on;
    row.classList.remove('hidden');
  }).catch(console.warn);

  box.addEventListener('change', () => {
    invoke('set_gpu_drawing', { on: box.checked }).catch((error) => {
      console.warn('Could not save the setting:', error);
      box.checked = !box.checked;
    });
  });
})();
