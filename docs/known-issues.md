# Known issues

## Intel Arc with an AMD integrated GPU may encode on the weaker one

Noted 2026-12-28 from code reading, never seen on real hardware.

`src-tauri/src/encoder_devices.rs` ranks GPUs by (dedicated, VRAM). The Intel
`i915`/`xe` drivers do not expose `mem_info_vram_total`, so an Arc card counts
as 0 bytes. An AMD APU that reports link width 16 counts as dedicated with more
VRAM, so VAAPI would try it first.

Left alone until someone with that hardware can test: a wrong guess could break
GPU selection that works today. A fix would stop missing VRAM from ranking a
card below an APU, after checking what an APU reports in `max_link_width`.
