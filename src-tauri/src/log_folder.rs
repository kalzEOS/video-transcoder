//! Where "Save log" writes: with the converted files, where it will be seen.

use std::path::{Path, PathBuf};

/// One folder per batch: the chosen output folder, or else the folder the
/// first converted file goes to.
pub fn for_batch(output_mode: &str, output_folder: &str, first_source: Option<&str>) -> PathBuf {
    let parent = first_source.and_then(|source| Path::new(source).parent());
    match (output_mode, parent) {
        ("beside", Some(parent)) => parent.join("output"),
        ("replace", Some(parent)) => parent.to_path_buf(),
        _ => PathBuf::from(output_folder),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_log_goes_where_the_first_file_goes() {
        let source = Some("/films/a.mkv");
        assert_eq!(for_batch("folder", "/out", source), Path::new("/out"));
        assert_eq!(
            for_batch("beside", "/out", source),
            Path::new("/films/output")
        );
        assert_eq!(for_batch("replace", "/out", source), Path::new("/films"));
        assert_eq!(for_batch("beside", "/out", None), Path::new("/out"));
    }
}
