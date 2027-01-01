//! GUI implementation of `BatchControl` — wraps the existing
//! `Mutex<BatchState>` and uses `AppHandle` emit-and-poll for prompts.
//!
//! Uses `tokio::task::block_in_place` to safely call async mutex operations
//! from synchronous `BatchControl` trait methods within a tokio runtime.

use std::sync::Arc;

use tauri::{AppHandle, Emitter};

use crate::events::BatchControl;

/// GUI batch control, wrapping the existing shared state and Tauri handle.
pub struct GuiBatchControl {
    state: Arc<crate::AppState>,
    app: AppHandle,
}

impl GuiBatchControl {
    pub fn new(state: Arc<crate::AppState>, app: AppHandle) -> Self {
        Self { state, app }
    }

    /// Run an async block from a sync context within a tokio runtime.
    /// Uses block_in_place to avoid deadlocking the runtime.
    fn block_on<F, T>(&self, f: F) -> T
    where
        F: std::future::Future<Output = T>,
    {
        tokio::task::block_in_place(|| tokio::runtime::Handle::current().block_on(f))
    }
}

/// Skip was asked for the file being worked on.
fn skipping_current(b: &crate::BatchState) -> bool {
    b.cancel_current
        || b.current_id
            .as_ref()
            .is_some_and(|id| b.skip_ids.contains(id))
}

impl BatchControl for GuiBatchControl {
    fn should_cancel_current(&self) -> bool {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            skipping_current(&b)
        })
    }

    fn file_started(&self, id: &str) {
        self.block_on(async {
            self.state.batch.lock().await.current_id = Some(id.to_string());
        });
    }

    fn skip_requested(&self, id: &str) -> bool {
        self.block_on(async { self.state.batch.lock().await.skip_ids.contains(id) })
    }

    fn skipped_outside_batch(&self) -> u32 {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            b.skip_ids.difference(&b.batch_ids).count() as u32
        })
    }

    fn should_cancel_all(&self) -> bool {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            b.cancel_all
        })
    }

    fn is_paused(&self) -> bool {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            b.paused
        })
    }

    fn clear_cancel_current(&self) {
        self.block_on(async {
            let mut b = self.state.batch.lock().await;
            b.cancel_current = false;
            // Or a skipped file would still count as being skipped.
            b.current_id = None;
        });
    }

    fn overwrite_always(&self) -> bool {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            b.overwrite_always
        })
    }

    fn set_overwrite_always(&self) {
        self.block_on(async {
            let mut b = self.state.batch.lock().await;
            b.overwrite_always = true;
        });
    }

    fn overwrite_prompt(&self, path: &str) -> String {
        let _ = self.app.emit("overwrite-prompt", path);

        self.block_on(async {
            loop {
                {
                    let mut b = self.state.batch.lock().await;
                    if let Some(response) = b.overwrite_response.take() {
                        return response;
                    }
                    if b.cancel_all {
                        let _ = self.app.emit("prompt-closed", ());
                        return "cancel".to_string();
                    }
                    // Skip was confirmed as the question was being sent.
                    if skipping_current(&b) {
                        let _ = self.app.emit("prompt-closed", ());
                        return "no".to_string();
                    }
                }
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
        })
    }

    fn hw_fallback_offered(&self) -> bool {
        self.block_on(async {
            let b = self.state.batch.lock().await;
            b.hw_fallback_offered
        })
    }

    fn set_hw_fallback_offered(&self) {
        self.block_on(async {
            let mut b = self.state.batch.lock().await;
            b.hw_fallback_offered = true;
        });
    }

    fn fallback_prompt(&self, filename: &str) -> String {
        let _ = self.app.emit("fallback-prompt", filename);

        self.block_on(async {
            loop {
                {
                    let mut b = self.state.batch.lock().await;
                    if let Some(response) = b.fallback_response.take() {
                        return response;
                    }
                    // Skip was confirmed as the question was being sent.
                    if b.cancel_all || skipping_current(&b) {
                        let _ = self.app.emit("prompt-closed", ());
                        return "no".to_string();
                    }
                }
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            }
        })
    }
}
