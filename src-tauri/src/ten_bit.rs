//! With several GPUs, the preferred one may not encode 10-bit (HDR) video.

use crate::encoder::{self, EncoderInfo};
use crate::events::EventSink;

/// The render device for one file. Only 10-bit work moves away from the
/// preferred device, and only when that device fails a 10-bit test frame.
pub async fn render_device(
    encoders: &[EncoderInfo],
    name: &str,
    ten_bit: bool,
    sink: &dyn EventSink,
) -> Option<String> {
    let preferred = encoder::encoder_render_device(encoders, name)?.to_string();
    #[cfg(target_os = "linux")]
    if ten_bit
        && encoder::test_encode(name, Some(&preferred), true)
            .await
            .is_err()
    {
        let nodes = encoder::find_dri_render_nodes_in(std::path::Path::new("/dev/dri"));
        for node in nodes.into_iter().filter(|node| *node != preferred) {
            if encoder::test_encode(name, Some(&node), true).await.is_ok() {
                sink.log(&format!("  Using {node} for 10-bit encoding"));
                return Some(node);
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (ten_bit, sink);
    Some(preferred)
}
