//! Reading GitHub's "latest release" answer: is it newer, and which download
//! fits this computer.

use serde::Deserialize;

pub const LATEST_URL: &str =
    "https://api.github.com/repos/kalzEOS/video-transcoder/releases/latest";
const DOWNLOAD_PREFIX: &str = "https://github.com/kalzEOS/video-transcoder/releases/download/";

#[derive(Debug, Deserialize)]
pub struct Release {
    pub tag_name: String,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub assets: Vec<Asset>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Asset {
    pub name: String,
    pub size: u64,
    pub browser_download_url: String,
    #[serde(default)]
    pub digest: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    LinuxAppImage,
    WindowsZip,
}

/// `v3.1.0-kalz.1`, `3.1` and the like, as numbers that can be compared.
pub fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let text = text.strip_prefix('v').unwrap_or(text);
    let mut parts = text.split(['-', '+']).next()?.split('.');
    let mut next = || parts.next().map_or(Some(0), |part| part.parse().ok());
    let version = (next()?, next()?, next()?);
    parts.next().is_none().then_some(version)
}

impl Release {
    /// The version to show, if this release is newer than `current`.
    pub fn newer_than(&self, current: &str) -> Option<String> {
        let (major, minor, patch) = parse_version(&self.tag_name)?;
        ((major, minor, patch) > parse_version(current)?)
            .then(|| format!("{major}.{minor}.{patch}"))
    }

    /// The download for this platform. None while the release is still being
    /// built, or if GitHub gives nothing to check the file against.
    pub fn asset_for(&self, platform: Platform) -> Option<&Asset> {
        // The names the release workflow uploads.
        let name = match platform {
            Platform::LinuxAppImage => "Video-Transcoder.AppImage",
            Platform::WindowsZip => "Video-Transcoder.zip",
        };
        self.assets.iter().find(|asset| {
            asset.name == name
                && asset.browser_download_url.starts_with(DOWNLOAD_PREFIX)
                && asset.sha256().is_some()
        })
    }
}

impl Asset {
    pub fn sha256(&self) -> Option<&str> {
        let hex = self.digest.as_deref()?.strip_prefix("sha256:")?;
        (hex.len() == 64 && hex.bytes().all(|b| b.is_ascii_hexdigit())).then_some(hex)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(name: &str) -> Asset {
        Asset {
            name: name.into(),
            size: 1,
            browser_download_url: format!("{DOWNLOAD_PREFIX}v3.1.0/{name}"),
            digest: Some(format!("sha256:{}", "a".repeat(64))),
        }
    }

    fn release(tag: &str, assets: Vec<Asset>) -> Release {
        Release {
            tag_name: tag.into(),
            body: None,
            assets,
        }
    }

    #[test]
    fn only_a_higher_version_counts() {
        let newer = |tag| release(tag, vec![]).newer_than("3.0.0");
        assert_eq!(newer("v3.1.0-kalz.1").as_deref(), Some("3.1.0"));
        assert_eq!(newer("v3.1").as_deref(), Some("3.1.0"));
        assert_eq!(newer("v3.0.10").as_deref(), Some("3.0.10"));
        assert_eq!(newer("v3.0.0-kalz.2"), None);
        assert_eq!(newer("v2.9.9"), None);
        assert_eq!(newer("ffmpeg-n8.1.4"), None);
        assert_eq!(newer("v3.1.0.1"), None);
    }

    #[test]
    fn picks_the_app_download_and_never_the_command_line_one() {
        let release = release(
            "v3.1.0",
            vec![
                asset("video-transcoder-cli-windows-full.zip"),
                asset("Video-Transcoder.zip"),
                asset("Video-Transcoder.AppImage"),
            ],
        );
        let picked = |platform| release.asset_for(platform).unwrap().name.as_str();
        assert_eq!(picked(Platform::WindowsZip), "Video-Transcoder.zip");
        assert_eq!(picked(Platform::LinuxAppImage), "Video-Transcoder.AppImage");
    }

    #[test]
    fn refuses_a_download_that_cannot_be_checked() {
        let mut unchecked = asset("Video-Transcoder.AppImage");
        unchecked.digest = None;
        let mut elsewhere = asset("Video-Transcoder.AppImage");
        elsewhere.browser_download_url = "https://example.com/b".into();
        let release = release("v3.1.0", vec![unchecked, elsewhere]);
        assert!(release.asset_for(Platform::LinuxAppImage).is_none());
    }
}
