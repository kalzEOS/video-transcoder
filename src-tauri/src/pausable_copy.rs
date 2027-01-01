//! A file copy that stands still while the batch is paused and can be stopped.

use std::path::Path;

use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::events::EventSink;

/// `stop` says when to give up, which also ends a pause. A copy given up is an
/// `Interrupted` error and leaves a part-written file for the caller to remove.
pub async fn copy(
    from: &Path,
    to: &Path,
    sink: &dyn EventSink,
    stop: &(dyn Fn() -> bool + Sync),
) -> std::io::Result<()> {
    let mut source = tokio::fs::File::open(from).await?;
    let permissions = source.metadata().await?.permissions();
    let mut target = tokio::fs::File::create(to).await?;
    let mut buffer = vec![0u8; 1024 * 1024];
    loop {
        while sink.pause_requested() && !stop() {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
        if stop() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::Interrupted,
                "Cancelled",
            ));
        }
        let read = source.read(&mut buffer).await?;
        if read == 0 {
            break;
        }
        target.write_all(&buffer[..read]).await?;
    }
    target.flush().await?;
    tokio::fs::set_permissions(to, permissions).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pipeline_progress::PipelineSink;
    use crate::test_helpers::{CancellableBatchControl, NoopSink};
    use std::sync::atomic::Ordering;

    #[tokio::test]
    async fn a_paused_copy_waits_and_cancel_stops_it() {
        let dir = tempfile::tempdir().unwrap();
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));
        std::fs::write(&from, b"contents").unwrap();
        let control = CancellableBatchControl::new();
        control.paused.store(true, Ordering::SeqCst);
        let sink = PipelineSink {
            inner: &NoopSink,
            control: &control,
        };
        let stop = || sink.cancellation_requested();

        let held = tokio::time::timeout(
            std::time::Duration::from_millis(500),
            copy(&from, &to, &sink, &stop),
        );
        assert!(held.await.is_err());
        assert!(std::fs::read(&to).unwrap().is_empty());

        control.cancel_all.store(true, Ordering::SeqCst);
        let stopped = copy(&from, &to, &sink, &stop).await.unwrap_err();
        assert_eq!(stopped.kind(), std::io::ErrorKind::Interrupted);
        assert!(std::fs::read(&to).unwrap().is_empty());

        control.cancel_all.store(false, Ordering::SeqCst);
        control.paused.store(false, Ordering::SeqCst);
        copy(&from, &to, &sink, &stop).await.unwrap();
        assert_eq!(std::fs::read(&to).unwrap(), b"contents");
    }
}
