//! Fetching the release, checking the download and installing it.

use super::release::{Asset, Platform, Release, LATEST_URL};
use super::swap;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::io::AsyncWriteExt;

/// Set by the window's Cancel button, read between downloaded pieces.
pub static CANCEL: AtomicBool = AtomicBool::new(false);
pub const CANCELLED: &str = "cancelled";

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        // GitHub refuses requests that name no client.
        .user_agent("video-transcoder")
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())
}

pub async fn latest() -> Result<Release, String> {
    let response = client()?
        .get(LATEST_URL)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let body = response.bytes().await.map_err(|e| e.to_string())?;
    serde_json::from_slice(&body).map_err(|e| e.to_string())
}

/// Download `asset` into `into`, and fail unless it is exactly the file GitHub
/// published.
async fn download(asset: &Asset, into: &Path, progress: impl Fn(u64)) -> Result<(), String> {
    let expected = asset.sha256().ok_or("The download cannot be checked.")?;
    let mut response = client()?
        .get(&asset.browser_download_url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("The download failed: {e}"))?;
    let mut file = tokio::fs::File::create(into)
        .await
        .map_err(|e| format!("Could not write the download: {e}"))?;
    let mut hash = Sha256::new();
    let (mut received, mut shown) = (0u64, u64::MAX);
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("The download was interrupted: {e}"))?
    {
        if CANCEL.load(Ordering::Acquire) {
            return Err(CANCELLED.into());
        }
        received += chunk.len() as u64;
        if received > asset.size {
            return Err("The download is larger than it should be.".into());
        }
        hash.update(&chunk);
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Could not write the download: {e}"))?;
        let percent = received * 100 / asset.size;
        if percent != shown {
            shown = percent;
            progress(percent);
        }
    }
    file.sync_all()
        .await
        .map_err(|e| format!("Could not write the download: {e}"))?;
    let actual: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if received != asset.size || !actual.eq_ignore_ascii_case(expected) {
        return Err("The download does not match the published file. Nothing was changed.".into());
    }
    Ok(())
}

/// Replace the app at `app` with the release's download. `lock` is a file that
/// keeps a second copy of the app from doing the same at the same time.
pub async fn install(
    asset: &Asset,
    platform: Platform,
    app: &Path,
    lock: &Path,
    progress: impl Fn(u64),
) -> Result<(), String> {
    let dir: PathBuf = app.parent().ok_or("The app has no folder.")?.into();
    let lock = std::fs::File::create(lock).map_err(|e| format!("Could not start: {e}"))?;
    lock.try_lock()
        .map_err(|_| "Another copy of the app is installing an update.")?;
    // Only safe under the lock: another copy's download looks the same.
    swap::remove_leftovers(&dir);
    // Made in the app's own folder: it proves the folder can be written, and
    // the final rename never crosses drives. Removed when dropped.
    let work = tempfile::Builder::new()
        .prefix(swap::WORK_PREFIX)
        .tempdir_in(&dir)
        .map_err(|e| {
            format!(
                "The app cannot write to {}: {e}. Move it to a folder of your own, \
                 or download the new version yourself.",
                dir.display()
            )
        })?;
    let downloaded = work.path().join("download");
    download(asset, &downloaded, progress).await?;
    let files = prepare(platform, &downloaded, app, work.path()).await?;
    // The last moment at which nothing has been changed.
    if CANCEL.load(Ordering::Acquire) {
        return Err(CANCELLED.into());
    }
    swap::replace_all(&files).map_err(|e| format!("Could not replace the app: {e}"))
}

async fn prepare(
    platform: Platform,
    downloaded: &Path,
    app: &Path,
    work: &Path,
) -> Result<Vec<(PathBuf, PathBuf)>, String> {
    match platform {
        Platform::LinuxAppImage => {
            make_runnable(downloaded, app)?;
            Ok(vec![(downloaded.into(), app.into())])
        }
        #[cfg(windows)]
        Platform::WindowsZip => {
            let unpacked = work.join("unpacked");
            unzip(downloaded, &unpacked).await?;
            swap::windows_files(&unpacked, app)
        }
        #[cfg(not(windows))]
        Platform::WindowsZip => {
            let _ = work;
            Err("Only Windows can install this download.".into())
        }
    }
}

/// Keep the old file's permissions, and make sure it can be run.
fn make_runnable(new: &Path, old: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(old).map_or(0o755, |m| m.permissions().mode());
        std::fs::set_permissions(new, std::fs::Permissions::from_mode(mode | 0o100))
            .map_err(|e| format!("Could not make the new app runnable: {e}"))?;
    }
    #[cfg(not(unix))]
    let _ = (new, old);
    Ok(())
}

#[cfg(windows)]
async fn unzip(zip: &Path, into: &Path) -> Result<(), String> {
    // By full path: by name, a powershell.exe beside the app would be run.
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    let powershell = Path::new(&root).join("System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    let mut command = tokio::process::Command::new(powershell);
    // The paths go through the environment: folder names may hold quotes or
    // brackets that PowerShell would read as part of the script.
    command
        .args([
            "-NoProfile",
            "-Command",
            "$ErrorActionPreference='Stop'; \
             Add-Type -AssemblyName System.IO.Compression.FileSystem; \
             [System.IO.Compression.ZipFile]::ExtractToDirectory($env:VT_ZIP, $env:VT_INTO)",
        ])
        .env("VT_ZIP", zip)
        .env("VT_INTO", into);
    crate::ffmpeg::hide_window(&mut command);
    let output = command
        .output()
        .await
        .map_err(|e| format!("Could not unpack the download: {e}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(format!(
            "Could not unpack the download: {}",
            String::from_utf8_lossy(&output.stderr)
        ))
    }
}
