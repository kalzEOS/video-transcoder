//! Remembers what a network source looked like when it was copied for staging,
//! so a file replaced on the share meanwhile is never deleted or overwritten.

use std::{path::Path, time::SystemTime};

pub struct SourceStamp {
    len: u64,
    modified: Option<SystemTime>,
}

impl SourceStamp {
    pub fn read(path: &Path) -> Option<Self> {
        let metadata = std::fs::metadata(path).ok()?;
        Some(Self {
            len: metadata.len(),
            modified: metadata.modified().ok(),
        })
    }

    pub fn unchanged(&self, path: &Path) -> bool {
        Self::read(path).is_some_and(|now| now.len == self.len && now.modified == self.modified)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_replaced_or_missing_file_is_not_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("movie.mkv");
        std::fs::write(&path, b"old").unwrap();
        let stamp = SourceStamp::read(&path).unwrap();
        assert!(stamp.unchanged(&path));
        std::fs::write(&path, b"a newer copy").unwrap();
        assert!(!stamp.unchanged(&path));
        std::fs::remove_file(&path).unwrap();
        assert!(!stamp.unchanged(&path));
    }
}
