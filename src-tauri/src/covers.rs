//! Cover art. FFmpeg's stream mapping does not carry a cover into the new file
//! as a cover, so it is added to the finished encode in a short second pass.
//! Approach adapted from obelisk-complex/histv-universal (GPL-3.0).

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde_json::Value;

use crate::events::EventSink;
use crate::process_control::PauseGuard;

/// The streams of `kind` that are not cover art.
fn tracks<'a>(probe: &'a Value, kind: &str) -> impl Iterator<Item = &'a Value> {
    let kind = kind.to_string();
    streams(probe).filter(move |s| s["codec_type"] == kind.as_str() && !is_cover(s))
}

fn streams(probe: &Value) -> impl Iterator<Item = &Value> {
    probe["streams"].as_array().into_iter().flatten()
}

fn is_cover(stream: &Value) -> bool {
    stream["codec_type"] == "video" && stream["disposition"]["attached_pic"] == 1
}

/// How many cover pictures a probed file has.
pub fn count(probe: &Value) -> usize {
    streams(probe).filter(|s| is_cover(s)).count()
}

/// Replaces `to` with `from` in one step, also when they are on different disks
/// (a job's workspace can be), so `to` is never left half written.
async fn move_over(from: &Path, to: &Path, sink: &dyn EventSink) -> std::io::Result<()> {
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    let parent = to.parent().filter(|p| !p.as_os_str().is_empty());
    let near = tempfile::NamedTempFile::new_in(parent.unwrap_or(Path::new(".")))?;
    let stop = || sink.cancellation_requested();
    crate::pausable_copy::copy(from, near.path(), sink, &stop).await?;
    near.persist(to)?;
    std::fs::remove_file(from)
}

/// Matroska reads an attached BMP back as a plain file, not a cover.
fn converts(cover: &Value, mkv: bool) -> bool {
    mkv && cover["codec_name"] == "bmp"
}

/// Writes every track's flags out as they are. Left to itself, FFmpeg marks a
/// first track as default when a file has several of a kind.
fn keep_flags(probe: &Value) -> Vec<OsString> {
    let mut args = Vec::new();
    for (kind, letter) in [("video", "v"), ("audio", "a"), ("subtitle", "s")] {
        for (n, track) in tracks(probe, kind).enumerate() {
            let flags: Vec<&str> = track["disposition"]
                .as_object()
                .into_iter()
                .flatten()
                .filter(|(_, set)| **set == 1)
                .map(|(name, _)| name.as_str())
                .collect();
            let flags = if flags.is_empty() {
                "0".to_string()
            } else {
                flags.join("+")
            };
            args.extend([format!("-disposition:{letter}:{n}").into(), flags.into()]);
        }
    }
    args
}

/// FFmpeg arguments that write `output` again with the `images` as its covers.
fn attach_args(
    output: &Path,
    probe: &Value,
    images: &[(std::path::PathBuf, &Value)],
    mkv: bool,
) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec!["-i".into(), output.into()];
    if mkv {
        // Matroska holds a cover as an attached file.
        args.extend(["-map", "0", "-c", "copy"].map(OsString::from));
        args.extend(keep_flags(probe));
        let attached = streams(probe)
            .filter(|s| s["codec_type"] == "attachment")
            .count();
        for (n, (image, cover)) in images.iter().enumerate() {
            let at = attached + n;
            let extension = image.extension().unwrap_or_default().to_string_lossy();
            let converted = converts(cover, mkv);
            let mimetype = cover["tags"]["mimetype"]
                .as_str()
                .filter(|_| !converted)
                .map(str::to_string)
                .unwrap_or_else(|| match extension.as_ref() {
                    "jpg" => "image/jpeg".to_string(),
                    other => format!("image/{other}"),
                });
            // MP4 covers have no name of their own.
            let name = cover["tags"]["filename"]
                .as_str()
                .filter(|_| !converted)
                .map(str::to_string)
                .unwrap_or_else(|| match n {
                    0 => format!("cover.{extension}"),
                    _ => format!("cover{}.{extension}", n + 1),
                });
            args.extend(["-attach".into(), image.into()]);
            args.extend([
                format!("-metadata:s:t:{at}").into(),
                format!("mimetype={mimetype}").into(),
                format!("-metadata:s:t:{at}").into(),
                format!("filename={name}").into(),
            ]);
            // Anything else written on the cover, such as who made the art.
            for (key, value) in details(cover) {
                args.extend([
                    format!("-metadata:s:t:{at}").into(),
                    format!("{key}={value}").into(),
                ]);
            }
        }
        return args;
    }
    // MP4 holds a cover as one more video track, marked as a picture.
    for (image, _) in images {
        args.extend(["-i".into(), image.into()]);
    }
    args.extend(["-map", "0:v", "-map", "0:a?", "-map", "0:s?"].map(OsString::from));
    for n in 0..images.len() {
        args.extend(["-map".into(), format!("{}:v", n + 1).into()]);
    }
    args.extend(
        [
            "-c",
            "copy",
            "-strict",
            "unofficial",
            "-movflags",
            "+faststart",
        ]
        .map(OsString::from),
    );
    args.extend(keep_flags(probe));
    let videos = tracks(probe, "video").count();
    for n in 0..images.len() {
        args.extend([
            format!("-disposition:v:{}", videos + n).into(),
            "attached_pic".into(),
        ]);
    }
    // MP4 reports a track's title as "name", which a copy would drop.
    for (kind, letter) in [("video", "v"), ("audio", "a"), ("subtitle", "s")] {
        for (n, track) in tracks(probe, kind).enumerate() {
            if let Some(name) = track["tags"]["name"].as_str() {
                args.extend([
                    format!("-metadata:s:{letter}:{n}").into(),
                    format!("title={name}").into(),
                ]);
            }
        }
    }
    args
}

/// Whether the batch is paused right now.
type Paused<'a> = &'a (dyn Fn() -> bool + Sync);

/// What someone wrote on a cover, beside its file name and picture type.
pub fn details(cover: &Value) -> impl Iterator<Item = (&String, &str)> {
    cover["tags"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(key, _)| {
            !matches!(
                key.to_ascii_lowercase().as_str(),
                "filename" | "mimetype" | "handler_name" | "vendor_id"
            )
        })
        .filter_map(|(key, value)| Some((key, value.as_str()?)))
        // "und" says no language was set.
        .filter(|(key, value)| !(key.eq_ignore_ascii_case("language") && *value == "und"))
}

/// Whether every source cover's details are on some cover of the output.
pub fn details_kept(source: &Value, output: &Value) -> bool {
    let covers = |probe: &Value| -> Vec<Vec<(String, String)>> {
        streams(probe)
            .filter(|s| is_cover(s))
            .map(|s| {
                details(s)
                    .map(|(key, value)| (key.to_ascii_lowercase(), value.to_string()))
                    .collect()
            })
            .collect()
    };
    let new = covers(output);
    covers(source)
        .iter()
        .all(|old| new.iter().any(|new| old.iter().all(|t| new.contains(t))))
}

/// Runs a command to completion, holding it while the batch is paused and
/// stopping it if the batch is cancelled.
async fn run(
    mut command: tokio::process::Command,
    sink: &dyn EventSink,
    paused: Paused<'_>,
) -> Result<Vec<u8>, String> {
    command
        .kill_on_drop(true)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let child = command.spawn().map_err(|e| e.to_string())?;
    let mut pause = PauseGuard::new(child.id().ok_or("FFmpeg PID unavailable")?);
    let output = child.wait_with_output();
    tokio::pin!(output);
    loop {
        tokio::select! {
            result = &mut output => {
                let result = result.map_err(|e| e.to_string())?;
                if result.status.success() {
                    return Ok(result.stdout);
                }
                let error = String::from_utf8_lossy(&result.stderr);
                return Err(error.lines().last().unwrap_or("FFmpeg failed").to_string());
            }
            _ = tokio::time::sleep(Duration::from_millis(200)) => {
                if sink.cancellation_requested() {
                    return Err("cancelled".into());
                }
                pause.set(paused())?;
            }
        }
    }
}

async fn probe(path: &Path, sink: &dyn EventSink, paused: Paused<'_>) -> Result<Value, String> {
    let mut command = crate::ffmpeg::ffprobe_command();
    command
        .args(["-v", "error", "-show_streams", "-of", "json"])
        .arg(path);
    serde_json::from_slice(&run(command, sink, paused).await?).map_err(|e| e.to_string())
}

async fn ffmpeg(
    args: Vec<OsString>,
    sink: &dyn EventSink,
    paused: Paused<'_>,
) -> Result<(), String> {
    let mut command = crate::ffmpeg::ffmpeg_command();
    command.args(["-v", "error", "-nostdin", "-y"]).args(args);
    run(command, sink, paused).await.map(|_| ())
}

/// Where to build the new copy. A job that already holds a disk reservation
/// works inside its own workspace, so its space is not counted twice.
enum Scratch {
    Job(PathBuf),
    Own(crate::temp_workspace::JobWorkspace),
}

impl Scratch {
    fn new(output: &Path, job: Option<&Path>) -> Result<Self, String> {
        let size = std::fs::metadata(output).map_err(|e| e.to_string())?.len();
        if let Some(job) = job {
            let elsewhere = output.parent().filter(|parent| {
                let key = crate::workspace_registry::filesystem_key;
                !matches!((key(parent), key(job)), (Ok(a), Ok(b)) if a == b)
            });
            let destination = elsewhere.map(|_| output);
            crate::temp_workspace::check_stage(job, destination, size, size, "adding cover art")?;
            return Ok(Self::Job(job.to_path_buf()));
        }
        let parent = output.parent().filter(|p| !p.as_os_str().is_empty());
        // The workspace reserves four times this figure: one copy of the
        // encode is all that is needed here.
        crate::temp_workspace::create_job_workspace(parent.unwrap_or(Path::new(".")), size / 4)
            .map(Self::Own)
    }

    fn path(&self) -> &Path {
        match self {
            Self::Job(path) => path,
            Self::Own(workspace) => workspace.path(),
        }
    }
}

/// Adds `source`'s cover art to the finished encode at `output`, which is left
/// as it was if that fails. `job` is the encode's own workspace, if it has one.
pub async fn carry(
    source: &Path,
    output: &Path,
    job: Option<&Path>,
    sink: &dyn EventSink,
    paused: Paused<'_>,
) -> Result<(), String> {
    let wanted = probe(source, sink, paused).await?;
    if count(&wanted) == 0 {
        return Ok(());
    }
    let had = probe(output, sink, paused).await?;
    let extension = output
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let mkv = extension == "mkv";
    if count(&had) > 0 || !(mkv || extension == "mp4") {
        return Ok(());
    }
    sink.processing_stage("finalizing", "Adding cover art...", None);
    // Removed with its owner, or by a later run if the app is killed.
    let scratch = Scratch::new(output, job)?;

    let mut images = Vec::new();
    for (n, cover) in streams(&wanted).filter(|s| is_cover(s)).enumerate() {
        let suffix = match cover["codec_name"].as_str() {
            Some("mjpeg") => "jpg",
            Some("png") => "png",
            Some("bmp") if mkv => "png",
            Some("bmp") => "bmp",
            Some(other) if mkv => other,
            other => {
                // The others still go in; the keep-original check sees the loss.
                let kind = other.unwrap_or("?");
                sink.log(&format!("  WARNING: MP4 cannot hold a {kind} cover"));
                continue;
            }
        };
        let image = scratch.path().join(format!("cover{n}.{suffix}"));
        let mut args: Vec<OsString> = vec!["-i".into(), source.into()];
        args.extend(["-map".into(), format!("0:{}", cover["index"]).into()]);
        let codec = if converts(cover, mkv) { "png" } else { "copy" };
        args.extend(
            [
                "-c:v",
                codec,
                "-frames:v",
                "1",
                "-f",
                "image2",
                "-update",
                "1",
            ]
            .map(OsString::from),
        );
        args.push(image.clone().into());
        ffmpeg(args, sink, paused).await?;
        images.push((image, cover));
    }

    if images.is_empty() {
        return Ok(());
    }

    let rebuilt = scratch.path().join(format!("with-cover.{extension}"));
    let mut args = attach_args(output, &had, &images, mkv);
    args.push(rebuilt.clone().into());
    ffmpeg(args, sink, paused).await?;
    move_over(&rebuilt, output, sink)
        .await
        .map_err(|e| format!("could not replace the encode: {e}"))?;
    let _ = std::fs::remove_file(&rebuilt);
    for (image, _) in &images {
        let _ = std::fs::remove_file(image);
    }
    sink.log("  Cover art carried over");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_helpers::NoopSink;

    fn make(args: &[&str], out: &Path) {
        let done = std::process::Command::new("ffmpeg")
            .args(["-v", "error", "-y"])
            .args(args)
            .arg(out)
            .output()
            .unwrap();
        assert!(
            done.status.success(),
            "{}",
            String::from_utf8_lossy(&done.stderr)
        );
    }

    fn inspect(path: &Path) -> Value {
        let out = std::process::Command::new("ffprobe")
            .args(["-v", "error", "-show_streams", "-of", "json"])
            .arg(path)
            .output()
            .unwrap();
        serde_json::from_slice(&out.stdout).unwrap()
    }

    /// The default and forced flags of every audio and subtitle track.
    fn flags(probe: &Value) -> Vec<(Value, Value)> {
        ["audio", "subtitle"]
            .iter()
            .flat_map(|kind| tracks(probe, kind))
            .map(|s| {
                (
                    s["disposition"]["default"].clone(),
                    s["disposition"]["forced"].clone(),
                )
            })
            .collect()
    }

    #[test]
    fn a_bmp_cover_is_attached_to_matroska_as_png() {
        let cover = serde_json::json!({"codec_name": "bmp", "tags": {"filename": "c.bmp"}});
        let images = [(PathBuf::from("cover0.png"), &cover)];
        let args = attach_args(Path::new("in.mkv"), &Value::Null, &images, true);
        assert!(args.contains(&"mimetype=image/png".into()));
        assert!(args.contains(&"filename=cover.png".into()));
    }

    #[tokio::test]
    async fn covers_are_added_without_changing_any_track() {
        if std::process::Command::new("ffmpeg")
            .arg("-version")
            .output()
            .is_err()
        {
            eprintln!("skipped: FFmpeg is not installed");
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let cue = dir.path().join("cue.srt");
        std::fs::write(&cue, "1\n00:00:00,000 --> 00:00:00,800\nHi\n").unwrap();
        let cue = cue.to_str().unwrap();
        let picture = dir.path().join("cover.jpg");
        make(
            &["-f", "lavfi", "-i", "color=red:s=64x96", "-frames:v", "1"],
            &picture,
        );
        let picture = picture.to_str().unwrap();
        // Two audio and two subtitle tracks, none of them the default.
        #[rustfmt::skip]
        let inputs = [
            "-f", "lavfi", "-i", "testsrc=d=1:s=128x72",
            "-f", "lavfi", "-i", "sine=d=1", "-i", cue,
            "-map", "0:v", "-map", "1:a", "-map", "1:a", "-map", "2:s", "-map", "2:s",
            "-disposition:a", "0", "-disposition:s", "0",
        ];
        let source = dir.path().join("source.mkv");
        let mut args = inputs.to_vec();
        #[rustfmt::skip]
        args.extend([
            "-default_mode", "passthrough", "-attach", picture,
            "-metadata:s:t:0", "mimetype=image/jpeg", "-metadata:s:t:0", "filename=cover.jpg",
        ]);
        make(&args, &source);

        for (extension, subtitles) in [("mkv", "srt"), ("mp4", "mov_text")] {
            let output = dir.path().join(format!("output.{extension}"));
            let mut args = inputs.to_vec();
            args.extend(["-c:s", subtitles]);
            if extension == "mkv" {
                args.extend(["-default_mode", "passthrough"]);
            }
            make(&args, &output);
            let before = inspect(&output);
            carry(&source, &output, None, &NoopSink, &|| false)
                .await
                .unwrap();
            let after = inspect(&output);
            assert_eq!(count(&after), 1, "{extension}");
            assert_eq!(flags(&after), flags(&before), "{extension}");
        }
    }
}
