//! The "Smooth animations" switch: lets WebKitGTK draw with the graphics card.
//!
//! Off by default, because drawing that way crashes or blanks the window on
//! some Linux machines. It is read before the window exists, so it lives in
//! its own small files instead of `config.json`.

use std::path::{Path, PathBuf};
use std::{fs, io};

/// Present while the switch is on.
const ENABLED: &str = "gpu-drawing";
/// Counts the starts since the page last reported that it had drawn.
const STARTING: &str = "gpu-drawing.starting";

/// The same folder Tauri uses for `config.json` on Linux.
fn data_dir() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| Some(PathBuf::from(std::env::var_os("HOME")?).join(".local/share")))?;
    Some(base.join("com.kalzi.videotranscoder"))
}

/// Whether this launch should use the graphics card. Two launches in a row
/// that never reported back turn the switch off; one may only mean the app
/// was closed straight away.
fn begin_in(dir: &Path) -> bool {
    if !dir.join(ENABLED).exists() {
        return false;
    }
    let unconfirmed = fs::read_to_string(dir.join(STARTING))
        .ok()
        .and_then(|count| count.parse::<u8>().ok())
        .unwrap_or(0);
    if unconfirmed >= 2 {
        let _ = set_in(dir, false);
        return false;
    }
    // Without the marker a failed start could not be noticed.
    fs::write(dir.join(STARTING), (unconfirmed + 1).to_string()).is_ok()
}

fn set_in(dir: &Path, on: bool) -> io::Result<()> {
    remove(&dir.join(STARTING))?;
    if on {
        fs::create_dir_all(dir)?;
        fs::write(dir.join(ENABLED), "")
    } else {
        remove(&dir.join(ENABLED))
    }
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Call once, before the window is created.
pub fn begin() -> bool {
    cfg!(target_os = "linux") && data_dir().is_some_and(|dir| begin_in(&dir))
}

#[cfg(feature = "custom-protocol")]
pub(crate) mod commands {
    use super::*;

    /// `None` where the switch does not apply.
    #[tauri::command]
    pub fn get_gpu_drawing() -> Option<bool> {
        if !cfg!(target_os = "linux") {
            return None;
        }
        data_dir().map(|dir| dir.join(ENABLED).exists())
    }

    #[tauri::command]
    pub fn set_gpu_drawing(on: bool) -> Result<(), String> {
        let dir = data_dir().ok_or("No folder to save the setting in")?;
        set_in(&dir, on).map_err(|error| error.to_string())
    }

    #[tauri::command]
    pub fn gpu_drawing_ready() {
        if let Some(dir) = data_dir() {
            let _ = remove(&dir.join(STARTING));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_starts_that_never_report_back_turn_the_switch_off() {
        let dir = std::env::temp_dir().join(format!("vt-gpu-drawing-{}", std::process::id()));
        assert!(!begin_in(&dir));
        set_in(&dir, true).unwrap();
        assert!(begin_in(&dir));
        remove(&dir.join(STARTING)).unwrap(); // the page reported back
        assert!(begin_in(&dir));
        assert!(begin_in(&dir)); // this time it did not
        assert!(!begin_in(&dir)); // nor the time after
        assert!(!dir.join(ENABLED).exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
