//! What the window can ask of the updater.

use super::release::Platform;
use crate::AppState;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

const CURRENT: &str = env!("CARGO_PKG_VERSION");

/// The app that was replaced during this run, waiting for a restart.
static INSTALLED: Mutex<Option<PathBuf>> = Mutex::new(None);

fn installed() -> Option<PathBuf> {
    INSTALLED.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    /// "current", "available", "notReady" or "installed"
    status: &'static str,
    version: String,
    notes: String,
    /// Why this copy cannot install it, if it cannot.
    blocked: Option<String>,
}

/// The file to replace, or why this copy cannot update itself.
fn target() -> Result<(Platform, PathBuf), String> {
    let by_hand = "Download the new version from github.com/kalzEOS/video-transcoder/releases.";
    if std::env::var_os("FLATPAK_ID").is_some() {
        return Err("This copy is updated through Flatpak.".into());
    }
    if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        // APPDIR too: APPIMAGE alone may be inherited from another program.
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if let (Some(image), Some(appdir)) =
            (std::env::var_os("APPIMAGE"), std::env::var_os("APPDIR"))
        {
            if exe.starts_with(appdir) {
                // Through a link, replace the real file and leave the link.
                let image = std::fs::canonicalize(image).map_err(|e| e.to_string())?;
                return Ok((Platform::LinuxAppImage, image));
            }
        }
    } else if cfg!(all(windows, target_arch = "x86_64")) {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        if exe.with_file_name("ffmpeg.exe").is_file() {
            return Ok((Platform::WindowsZip, exe));
        }
    }
    Err(format!("This copy cannot update itself. {by_hand}"))
}

#[tauri::command]
pub fn app_version() -> &'static str {
    CURRENT
}

#[cfg(feature = "downloader")]
#[tauri::command]
pub async fn check_for_update() -> Result<Check, String> {
    if installed().is_some() {
        return Ok(Check {
            status: "installed",
            ..Check::default()
        });
    }
    let release = super::install::latest().await?;
    let Some(version) = release.newer_than(CURRENT) else {
        return Ok(Check {
            status: "current",
            ..Check::default()
        });
    };
    let target = target();
    let ready = target
        .as_ref()
        .map_or(true, |(platform, _)| release.asset_for(*platform).is_some());
    Ok(Check {
        status: if ready { "available" } else { "notReady" },
        version,
        notes: release.body.unwrap_or_default(),
        blocked: target.err(),
    })
}

/// Keeps conversions from starting while files are being replaced.
#[cfg(feature = "downloader")]
async fn set_updating(state: &AppState, updating: bool) -> Result<(), String> {
    let mut batch = state.batch.lock().await;
    if updating && batch.running {
        return Err("Wait for the conversion to finish before updating.".into());
    }
    if updating && batch.updating {
        return Err("An update is already being installed.".into());
    }
    batch.updating = updating;
    Ok(())
}

#[cfg(feature = "downloader")]
#[tauri::command]
pub async fn install_update(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<AppState>>,
    version: String,
) -> Result<(), String> {
    use super::install;
    use std::sync::atomic::Ordering;
    use tauri::{Emitter, Manager};

    // A second install would back up the new app over the old one.
    if installed().is_some() {
        return Ok(());
    }
    let (platform, path) = target()?;
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    let lock = data.join("update.lock");
    set_updating(&state, true).await?;
    install::CANCEL.store(false, Ordering::Release);
    let result = async {
        let release = install::latest().await?;
        // Install what the window showed, not whatever is newest by now.
        if release.newer_than(CURRENT).as_deref() != Some(version.as_str()) {
            return Err("The latest version has changed. Check again.".to_string());
        }
        let asset = release
            .asset_for(platform)
            .ok_or("The download is not ready yet. Try again later.")?;
        install::install(asset, platform, &path, &lock, |percent| {
            let _ = app.emit("update-progress", percent);
        })
        .await
    }
    .await;
    if result.is_ok() {
        *INSTALLED.lock().unwrap_or_else(|e| e.into_inner()) = Some(path);
    }
    set_updating(&state, false).await?;
    result
}

#[cfg(feature = "downloader")]
#[tauri::command]
pub fn cancel_update() {
    super::install::CANCEL.store(true, std::sync::atomic::Ordering::Release);
}

// Builds without the downloader (Flatpak) have nothing to check with.
#[cfg(not(feature = "downloader"))]
#[tauri::command]
pub async fn check_for_update() -> Result<Check, String> {
    Err(target()
        .err()
        .unwrap_or_else(|| "This copy cannot check for updates.".into()))
}

#[cfg(not(feature = "downloader"))]
#[tauri::command]
pub async fn install_update(version: String) -> Result<(), String> {
    let _ = version;
    Err("This copy cannot update itself.".into())
}

#[cfg(not(feature = "downloader"))]
#[tauri::command]
pub fn cancel_update() {}

#[tauri::command]
pub async fn restart_after_update(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<AppState>>,
) -> Result<(), String> {
    let path = installed().ok_or("No update is waiting.")?;
    // Held until the app exits, so that no conversion starts in between.
    let mut batch = state.batch.lock().await;
    if batch.running {
        return Err("Wait for the conversion to finish before restarting.".into());
    }
    let mut command = std::process::Command::new(path);
    crate::host_env::restore(&mut command);
    command
        .spawn()
        .map_err(|e| format!("Could not start the new version: {e}. Open it yourself."))?;
    batch.updating = true;
    app.exit(0);
    Ok(())
}
