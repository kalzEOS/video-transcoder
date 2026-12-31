//! Keeps FFmpeg from reading a file name as something else. Adapted from
//! obelisk-complex/histv-universal (GPL-3.0).

use std::path::{Component, Path, PathBuf};

/// `path` in a form FFmpeg reads as a file. A relative one with a `:` reads as
/// a protocol, and one starting with `-` as an option.
pub fn file_arg(path: &Path) -> PathBuf {
    let drive = matches!(path.components().next(), Some(Component::Prefix(_)));
    let text = path.to_string_lossy();
    if path.is_relative() && !drive && (text.contains(':') || text.starts_with('-')) {
        Path::new(".").join(path)
    } else {
        path.to_path_buf()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_ffmpeg_would_misread_get_a_leading_dot() {
        let arg = |path| file_arg(Path::new(path));
        assert_eq!(arg("ab:c.mkv"), Path::new("./ab:c.mkv"));
        // On Windows, one letter and a colon is a drive.
        #[cfg(not(windows))]
        assert_eq!(arg("a:b.mkv"), Path::new("./a:b.mkv"));
        assert_eq!(arg("-new"), Path::new("./-new"));
        assert_eq!(arg("output"), Path::new("output"));
        assert_eq!(arg("./a:b"), Path::new("./a:b"));
        #[cfg(not(windows))]
        assert_eq!(arg("/srv/a:b"), Path::new("/srv/a:b"));
        #[cfg(windows)]
        assert_eq!(arg(r"C:\a"), Path::new(r"C:\a"));
    }
}
