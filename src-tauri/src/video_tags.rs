//! Video track tags and flags for the HDR10+ remux. GPAC's MP4 carries its own
//! handler name and none of the encode's, so they are set explicitly.

use serde_json::Value;

fn video(probe: &Value) -> Option<&Value> {
    let streams = probe["streams"].as_array()?;
    streams
        .iter()
        .find(|s| s["codec_type"] == "video" && s["disposition"]["attached_pic"] != 1)
}

/// Explicit values, because `-map_metadata:s` would stop FFmpeg copying the
/// other tracks' tags.
pub fn tag_args(probe: &Value) -> Vec<String> {
    let video = video(probe);
    ["language", "title", "handler_name"]
        .into_iter()
        .flat_map(|key| {
            // An empty value removes the tag.
            let value = video.and_then(|s| s["tags"][key].as_str()).unwrap_or("");
            ["-metadata:s:v:0".to_string(), format!("{key}={value}")]
        })
        .collect()
}

pub fn disposition(probe: &Value) -> String {
    let flags: Vec<_> = video(probe)
        .and_then(|s| s["disposition"].as_object())
        .into_iter()
        .flatten()
        .filter(|(_, v)| v.as_u64() == Some(1))
        .map(|(k, _)| k.as_str())
        .collect();
    if flags.is_empty() {
        "0".into()
    } else {
        flags.join("+")
    }
}
