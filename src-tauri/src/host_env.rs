//! System programs started from inside the AppImage must not see its
//! libraries and settings: built for an older distribution, they stop a newer
//! system's programs from starting.

use std::ffi::OsString;
use std::path::Path;
use std::process::Command;

/// Call on every command before it starts. Programs shipped inside the
/// AppImage keep its environment; so does everything outside an AppImage.
pub fn restore(command: &mut Command) {
    let Some(appdir) = std::env::var_os("APPDIR") else {
        return;
    };
    let appdir = Path::new(&appdir);
    if Path::new(command.get_program()).starts_with(appdir) {
        return;
    }
    for (name, value) in changes(std::env::vars_os(), appdir) {
        match value {
            Some(value) => command.env(name, value),
            None => command.env_remove(name),
        };
    }
}

/// The variables to alter: `None` removes one.
fn changes(
    vars: impl Iterator<Item = (OsString, OsString)>,
    appdir: &Path,
) -> Vec<(OsString, Option<OsString>)> {
    vars.filter_map(|(name, value)| {
        // The AppImage's launch script forces this theme; a user's own stays.
        if name == "GTK_THEME" && value.to_string_lossy().starts_with("Adwaita:") {
            return Some((name, None));
        }
        if name == "APPDIR" {
            return None;
        }
        let parts: Vec<_> = std::env::split_paths(&value).collect();
        let kept: Vec<_> = parts
            .iter()
            .filter(|part| !part.starts_with(appdir))
            .collect();
        if kept.len() == parts.len() {
            return None;
        }
        // An empty entry would mean "the current folder".
        let kept: Vec<_> = kept
            .into_iter()
            .filter(|part| !part.as_os_str().is_empty())
            .collect();
        let value = (!kept.is_empty()).then(|| std::env::join_paths(kept).ok());
        Some((name, value.flatten()))
    })
    .collect()
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn only_the_appimage_entries_are_taken_out() {
        let vars = [
            ("LD_LIBRARY_PATH", "/tmp/app/usr/lib:"),
            ("PATH", "/tmp/app/usr/bin:/usr/bin"),
            ("GTK_THEME", "Adwaita:dark"),
            ("HOME", "/home/someone"),
        ];
        let changed = changes(
            vars.into_iter().map(|(n, v)| (n.into(), v.into())),
            Path::new("/tmp/app"),
        );
        assert_eq!(
            changed,
            [
                ("LD_LIBRARY_PATH".into(), None),
                ("PATH".into(), Some("/usr/bin".into())),
                ("GTK_THEME".into(), None),
            ]
        );
    }
}
