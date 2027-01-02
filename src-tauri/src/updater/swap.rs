//! Putting new files where the old ones are, keeping one backup of each.

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Start of the name of everything the updater creates while it works.
pub const WORK_PREFIX: &str = ".video-transcoder-update-";

fn backup_path(path: &Path) -> PathBuf {
    let mut name = OsString::from(path.as_os_str());
    name.push(".old");
    name.into()
}

/// Remove what an update that was cut off left behind.
pub fn remove_leftovers(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if !entry.file_name().to_string_lossy().starts_with(WORK_PREFIX) {
            continue;
        }
        let _ = match entry.file_type() {
            Ok(kind) if kind.is_dir() => fs::remove_dir_all(entry.path()),
            _ => fs::remove_file(entry.path()),
        };
    }
}

/// Move each `new` file to its `target`; the file that was there becomes
/// `target.old`. Either all are replaced or none is.
pub fn replace_all(files: &[(PathBuf, PathBuf)]) -> io::Result<()> {
    let mut done: Vec<(&Path, bool)> = Vec::new();
    for (new, target) in files {
        match replace_one(new, target) {
            Ok(had_old) => done.push((target, had_old)),
            Err(error) => {
                let mut stuck = String::new();
                for (target, had_old) in done.into_iter().rev() {
                    // Renaming over the new file fails on Windows only while
                    // it runs, and nothing here has been started.
                    let undone = if had_old {
                        fs::rename(backup_path(target), target)
                    } else {
                        fs::remove_file(target)
                    };
                    if undone.is_err() && had_old {
                        let backup = backup_path(target);
                        stuck += &format!(". The previous file is now {}", backup.display());
                    }
                }
                return Err(io::Error::new(error.kind(), format!("{error}{stuck}")));
            }
        }
    }
    Ok(())
}

/// Returns whether there was a file to keep.
fn replace_one(new: &Path, target: &Path) -> io::Result<bool> {
    let backup = backup_path(target);
    let had_old = target.exists();
    if had_old {
        if backup.exists() {
            fs::remove_file(&backup)?;
        }
        keep(target, &backup)?;
    }
    if let Err(error) = fs::rename(new, target) {
        // Where the file never left, failing to move the backup over it is fine.
        if had_old && fs::rename(&backup, target).is_err() && !target.exists() {
            let message = format!("{error}. The previous file is now {}", backup.display());
            return Err(io::Error::new(error.kind(), message));
        }
        return Err(error);
    }
    Ok(had_old)
}

/// Make the backup. Here the file also stays in place, so that the rename over
/// it is one step and the app is never missing, even if this is cut off.
#[cfg(unix)]
fn keep(target: &Path, backup: &Path) -> io::Result<()> {
    // Some drives have no hard links.
    fs::hard_link(target, backup).or_else(|_| fs::copy(target, backup).map(drop))
}

/// Windows will not rename over a running program, only move it aside.
#[cfg(not(unix))]
fn keep(target: &Path, backup: &Path) -> io::Result<()> {
    fs::rename(target, backup)
}

/// Where each file of the unpacked Windows download goes. The app keeps the
/// name it has now.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
pub fn windows_files(unpacked: &Path, app: &Path) -> Result<Vec<(PathBuf, PathBuf)>, String> {
    let dir = app.parent().ok_or("The app has no folder.")?;
    let mut files = Vec::new();
    for name in ["ffmpeg.exe", "ffprobe.exe", "THIRD-PARTY-LICENCES"] {
        let new = unpacked.join(name);
        if new.is_file() {
            files.push((new, dir.join(name)));
        } else if name.ends_with(".exe") {
            return Err(format!("The download has no {name}."));
        }
    }
    let new_app = fs::read_dir(unpacked)
        .map_err(|e| e.to_string())?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            name.to_ascii_lowercase().starts_with("video-transcoder") && name.ends_with(".exe")
        })
        .ok_or("The download has no app in it.")?;
    // Last, so that a failure before it leaves the app untouched.
    files.push((new_app, app.to_path_buf()));
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(path: &Path) -> String {
        fs::read_to_string(path).unwrap()
    }

    #[test]
    fn keeps_one_backup_and_the_file_name() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("App.AppImage");
        let backup = dir.path().join("App.AppImage.old");
        let new = dir.path().join("new");
        fs::write(&target, "two").unwrap();
        fs::write(&backup, "one").unwrap();
        fs::write(&new, "three").unwrap();
        replace_all(&[(new, target.clone())]).unwrap();
        assert_eq!(read(&target), "three");
        assert_eq!(read(&backup), "two");
    }

    #[test]
    fn a_failure_puts_every_file_back() {
        let dir = tempfile::tempdir().unwrap();
        let (first, second) = (dir.path().join("first"), dir.path().join("second"));
        let added = dir.path().join("added");
        fs::write(&first, "old first").unwrap();
        fs::write(&second, "old second").unwrap();
        let (new_first, new_added) = (dir.path().join("n1"), dir.path().join("n2"));
        fs::write(&new_first, "new first").unwrap();
        fs::write(&new_added, "new").unwrap();
        let missing = dir.path().join("missing");
        let result = replace_all(&[
            (new_first, first.clone()),
            (new_added, added.clone()),
            (missing, second.clone()),
        ]);
        assert!(result.is_err());
        assert_eq!(read(&first), "old first");
        assert_eq!(read(&second), "old second");
        assert!(!added.exists());
    }

    #[test]
    fn windows_download_maps_onto_the_renamed_app() {
        let dir = tempfile::tempdir().unwrap();
        let unpacked = dir.path().join("unpacked");
        fs::create_dir(&unpacked).unwrap();
        for name in ["video-transcoder-windows.exe", "ffmpeg.exe", "extra.dll"] {
            fs::write(unpacked.join(name), name).unwrap();
        }
        let app = dir.path().join("My Transcoder.exe");
        assert!(windows_files(&unpacked, &app).is_err());
        fs::write(unpacked.join("ffprobe.exe"), "probe").unwrap();
        let files = windows_files(&unpacked, &app).unwrap();
        assert_eq!(files.len(), 3);
        assert_eq!(files[2].0, unpacked.join("video-transcoder-windows.exe"));
        assert_eq!(files[2].1, app);
    }

    #[test]
    fn only_the_updaters_own_leftovers_are_removed() {
        let dir = tempfile::tempdir().unwrap();
        let mine = dir.path().join(format!("{WORK_PREFIX}abc"));
        let theirs = dir.path().join("video.mkv");
        fs::create_dir(&mine).unwrap();
        fs::write(&theirs, "x").unwrap();
        remove_leftovers(dir.path());
        assert!(!mine.exists());
        assert!(theirs.exists());
    }
}
