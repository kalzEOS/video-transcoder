// Quality presets change encoding quality; only Compatibility mode changes HDR.
// Compatibility mode forces SDR; remember the choice so turning it off restores it.
function createCompatHdrMemory() {
  let previous = null;
  return {
    apply(mode, compatibilityMode) {
      if (compatibilityMode) {
        previous ??= mode;
        return 'sdr';
      }
      const restored = previous ?? mode;
      previous = null;
      return restored;
    },
    forget() { previous = null; }
  };
}

function hdrModeAvailability(items, compatibilityMode) {
  const files = items.filter(item => item.videoCodec &&
    ['pending', 'probing'].includes((item.status || 'pending').toLowerCase()));
  const hdr10Reason = compatibilityMode
    ? 'Not available in Compatibility mode.'
    : files.some(item => !item.isHdr || item.colorTransfer !== 'smpte2084' ||
        item.videoFormat?.bitDepth !== 10 || item.videoCodec === 'h264')
      ? 'Needs 10-bit HDR10 videos only, not H.264.' : '';
  const hdr10plusReason = compatibilityMode
    ? 'Not available in Compatibility mode.'
    : files.some(item => !item.isHdr || item.colorTransfer !== 'smpte2084' ||
        item.videoCodec !== 'hevc' || item.videoFormat?.bitDepth !== 10)
      ? 'Needs 10-bit HDR10 videos in HEVC only.' : '';
  return { hdr10Reason, hdr10plusReason };
}

// Whether one file can be converted with the chosen HDR mode.
function hdrCanTake(item, mode, compatibilityMode) {
  return !hdrModeAvailability([item], compatibilityMode)[`${mode}Reason`];
}

if (typeof module !== 'undefined') module.exports = { createCompatHdrMemory, hdrModeAvailability, hdrCanTake };
