use std::path::Path;

use crate::encoder::run_encode_loop;
use crate::events::BatchControl;
use crate::queue::QueueItemStatus;
use crate::test_helpers::{default_settings, make_queue_item, synthetic_probe, NoopSink};

/// Every file was asked to be skipped before its turn.
struct SkipAll {
    cancelled: bool,
}

impl BatchControl for SkipAll {
    fn should_cancel_current(&self) -> bool {
        false
    }
    fn should_cancel_all(&self) -> bool {
        self.cancelled
    }
    fn is_paused(&self) -> bool {
        false
    }
    fn clear_cancel_current(&self) {}
    fn overwrite_always(&self) -> bool {
        false
    }
    fn set_overwrite_always(&self) {}
    fn overwrite_prompt(&self, _: &str) -> String {
        "no".into()
    }
    fn hw_fallback_offered(&self) -> bool {
        false
    }
    fn set_hw_fallback_offered(&self) {}
    fn fallback_prompt(&self, _: &str) -> String {
        "no".into()
    }
    fn skip_requested(&self, _: &str) -> bool {
        true
    }
    fn skipped_outside_batch(&self) -> u32 {
        1
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn skipped_files_are_counted_and_left_alone() {
    check(false).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn skipped_files_still_count_when_cancel_ends_the_run_first() {
    check(true).await;
}

async fn check(cancelled: bool) {
    let root = tempfile::tempdir().unwrap();
    let sources: Vec<_> = ["a.mkv", "b.mkv"].map(|name| root.path().join(name)).into();
    let mut queue = Vec::new();
    for source in &sources {
        std::fs::write(source, b"source sentinel").unwrap();
        let probe = synthetic_probe("h264", 1.0, 1.0, false);
        let path = source.to_str().unwrap();
        queue.push(make_queue_item(path, QueueItemStatus::Pending, probe));
    }
    let mut settings = default_settings();
    settings.output_folder = root.path().join("out").to_string_lossy().into_owned();
    settings.delete_source = true;

    let result = run_encode_loop(
        &NoopSink,
        &SkipAll { cancelled },
        &mut queue,
        &settings,
        &[],
        None,
        None,
    )
    .await;

    // Both queued files, and one added mid-batch.
    assert_eq!(result, (0, 0, 3, cancelled));
    assert!(queue.iter().all(|i| i.status == QueueItemStatus::Skipped));
    assert!(sources.iter().all(|s| Path::new(s).exists()));
}
