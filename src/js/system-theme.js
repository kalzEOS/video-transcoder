// The "System" theme: our default light or dark theme, whichever the system uses.
const SYSTEM_THEME = 'System';
// Only light or dark is taken from the system, not its colours.
const SYSTEM_LABEL = 'Light or dark (follows system)';

function resolveTheme(name, systemIsDark) {
  if (name !== SYSTEM_THEME) return name;
  return systemIsDark ? 'Default Dark' : 'Default Light';
}

if (typeof module !== 'undefined') module.exports = { SYSTEM_THEME, SYSTEM_LABEL, resolveTheme };
