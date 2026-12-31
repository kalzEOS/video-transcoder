//! What must survive into the new file before an original may be replaced or
//! deleted: tracks, their names and languages, forced flags, audio channels,
//! picture size, chapters, cover art and tags.

use crate::events::EventSink;
use std::process::Stdio;
use serde_json::Value;
use std::sync::atomic::AtomicBool;

/// Set when "Delete source" is unticked while a batch is running.
pub static KEEP_SOURCES: AtomicBool = AtomicBool::new(false);

/// Tags that describe the container or the encode rather than the video.
fn technical(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    // Android notes its own version and capture settings in every video.
    if key.starts_with("com.android.") {
        return true;
    }
    let key = key.split('-').next().unwrap_or_default();
    matches!(
        key,
        "encoder"
            | "major_brand"
            | "minor_version"
            | "compatible_brands"
            | "handler_name"
            | "vendor_id"
            | "bps"
            | "duration"
            | "number_of_frames"
            | "number_of_bytes"
    ) || key.starts_with("_statistics")
}

fn tags(node: &Value) -> Vec<(String, String)> {
    node["tags"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| !technical(key))
        .filter_map(|(key, value)| {
            let (mut key, value) = (key.to_ascii_lowercase(), value.as_str()?);
            // MP4 files a track's title under "name".
            if key == "name" {
                key = "title".into();
            }
            (!(key == "language" && value == "und")).then(|| (key, value.to_string()))
        })
        .collect()
}

fn streams<'a>(probe: &'a Value, kind: &str) -> Vec<&'a Value> {
    probe["streams"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| s["codec_type"] == kind && s["disposition"]["attached_pic"] != 1)
        .collect()
}

/// The first thing the new file is missing, if any.
fn loss(source: &Value, output: &Value) -> Option<String> {
    for kind in ["video", "audio", "subtitle"] {
        let (old, new) = (streams(source, kind), streams(output, kind));
        if new.len() < old.len() {
            return Some(format!("a {kind} track"));
        }
        for (number, (a, b)) in old.iter().zip(&new).enumerate() {
            let track = format!("{kind} track {}", number + 1);
            let kept = tags(b);
            if let Some((key, _)) = tags(a)
                .into_iter()
                .find(|tag| matches!(tag.0.as_str(), "language" | "title") && !kept.contains(tag))
            {
                return Some(format!("the {key} of {track}"));
            }
            if a["disposition"]["forced"] == 1 && b["disposition"]["forced"] != 1 {
                return Some(format!("the forced mark of {track}"));
            }
            if kind == "audio" && b["channels"].as_u64() < a["channels"].as_u64() {
                return Some(format!("channels of {track}"));
            }
            // Odd sizes may be padded by one pixel; anything smaller is a loss.
            if kind == "video"
                && ["width", "height"]
                    .iter()
                    .any(|k| b[k].as_u64() < a[k].as_u64())
            {
                return Some("picture size".into());
            }
        }
    }
    if crate::covers::count(output) < crate::covers::count(source) {
        return Some("the cover art".into());
    }
    if !crate::covers::details_kept(source, output) {
        return Some("the details written on the cover art".into());
    }
    let chapters = |p: &Value| -> Vec<Vec<(String, String)>> {
        p["chapters"]
            .as_array()
            .into_iter()
            .flatten()
            .map(tags)
            .collect()
    };
    let (old, new) = (chapters(source), chapters(output));
    if new.len() < old.len()
        || old
            .iter()
            .zip(&new)
            .any(|(a, b)| a.iter().any(|t| !b.contains(t)))
    {
        return Some("chapters".into());
    }
    let kept = tags(&output["format"]);
    tags(&source["format"])
        .into_iter()
        .find(|tag| !kept.contains(tag))
        .map(|(key, _)| format!("the \"{key}\" tag"))
}

async fn probe(path: &str, sink: &dyn EventSink) -> Result<Value, String> {
    let child = crate::ffmpeg::ffprobe_command()
        .args([
            "-v",
            "error",
            "-show_streams",
            "-show_chapters",
            "-show_format",
            "-of",
            "json",
        ])
        .arg(path)
        .kill_on_drop(true)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not inspect '{path}': {e}"))?;
    // Stops waiting on a stalled drive when the batch is cancelled.
    let result = crate::pipeline_progress::capture_output(child, sink)
        .await
        .map_err(|e| format!("Could not inspect '{path}': {e}"))?;
    if !result.status.success() {
        return Err(format!("Could not inspect '{path}'"));
    }
    serde_json::from_slice(&result.stdout).map_err(|e| e.to_string())
}

pub async fn verify(source: &str, output: &str, sink: &dyn EventSink) -> Result<(), String> {
    match loss(&probe(source, sink).await?, &probe(output, sink).await?) {
        None => Ok(()),
        Some(what) => Err(format!("The new file is missing {what}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn file() -> Value {
        json!({
            "streams": [
                {"codec_type": "video", "width": 1920, "height": 1080},
                {"codec_type": "audio", "channels": 6,
                 "tags": {"language": "fre", "title": "Commentary", "BPS-eng": "1"}},
                {"codec_type": "subtitle", "disposition": {"forced": 1}}
            ],
            "chapters": [{"tags": {"title": "One"}}],
            "format": {"tags": {"title": "My Film", "ENCODER": "old",
                                 "com.android.version": "14"}}
        })
    }

    #[test]
    fn a_cover_that_lost_its_credit_is_a_loss() {
        let cover = |tags: Value| {
            let mut probe = file();
            probe["streams"].as_array_mut().unwrap().push(json!({
                "codec_type": "video", "disposition": {"attached_pic": 1}, "tags": tags
            }));
            probe
        };
        let credited = cover(json!({"filename": "cover.jpg", "title": "Art by A"}));
        assert_eq!(loss(&credited, &credited), None);
        assert_eq!(
            loss(&credited, &cover(json!({"filename": "cover.jpg"}))).as_deref(),
            Some("the details written on the cover art")
        );
    }

    #[test]
    fn technical_differences_and_tag_case_are_not_losses() {
        let mut output = file();
        output["format"]["tags"] = json!({"TITLE": "My Film", "encoder": "new"});
        output["streams"][1]["tags"] = json!({"language": "fre", "title": "Commentary"});
        assert_eq!(loss(&file(), &output), None);
    }

    #[test]
    fn mp4_track_names_count_as_titles() {
        let mut output = file();
        output["streams"][1]["tags"] = json!({"language": "fre", "name": "Commentary"});
        assert_eq!(loss(&file(), &output), None);
    }

    #[test]
    fn each_kind_of_loss_is_reported() {
        let check = |change: fn(&mut Value), expected: &str| {
            let mut output = file();
            change(&mut output);
            assert_eq!(loss(&file(), &output).as_deref(), Some(expected));
        };
        check(|o| o["streams"][0]["height"] = json!(1072), "picture size");
        check(
            |o| o["streams"][1]["channels"] = json!(2),
            "channels of audio track 1",
        );
        check(
            |o| o["streams"][1]["tags"]["language"] = json!("und"),
            "the language of audio track 1",
        );
        check(
            |o| o["streams"][2]["disposition"]["forced"] = json!(0),
            "the forced mark of subtitle track 1",
        );
        check(|o| o["chapters"] = json!([]), "chapters");

        let mut with_cover = file();
        with_cover["streams"]
            .as_array_mut()
            .unwrap()
            .push(json!({"codec_type": "video", "disposition": {"attached_pic": 1}}));
        assert_eq!(loss(&with_cover, &file()).as_deref(), Some("the cover art"));
        assert_eq!(loss(&with_cover, &with_cover), None);
        check(|o| o["format"]["tags"] = json!({}), "the \"title\" tag");
    }
}
