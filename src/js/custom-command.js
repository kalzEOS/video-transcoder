// A custom command saved before the app could run one must not suddenly start
// running: it runs only after the user picks or edits it in this version.
function createCustomCommandGate() {
  let ready = false;
  return {
    load(config) {
      ready = config.customCommandReady === true;
      const held = config.postAction === 'Custom Command' && !ready;
      return { postAction: held ? 'None' : config.postAction || 'None', held };
    },
    choose() { ready = true; },
    isReady: () => ready,
  };
}

if (typeof module !== 'undefined') module.exports = { createCustomCommandGate };
