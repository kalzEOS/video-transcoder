//! Graphics cards only encode pictures above a minimum size. That is not a fault
//! to ask about: the processor can simply take the file instead.

/// Whether FFmpeg's error output says the picture is too small for the graphics
/// card (VA-API and NVENC wording). Too large is not this: the processor could
/// take hours, so that is still asked about.
pub fn too_small(stderr: &str) -> bool {
    stderr.contains("Frame Dimension less than the minimum supported value")
        || stderr.lines().any(|line| below_minimum(line) == Some(true))
}

/// VA-API: "...at size 320x240 (constraints: width 384-8192 height 128-4352)."
fn below_minimum(line: &str) -> Option<bool> {
    let (_, rest) = line.split_once("Hardware does not support encoding at size ")?;
    let (size, limits) = rest.split_once(" (constraints: width ")?;
    let (width, height) = size.split_once('x')?;
    let (min_width, limits) = limits.split_once('-')?;
    let (_, limits) = limits.split_once(" height ")?;
    let (min_height, _) = limits.split_once('-')?;
    let number = |text: &str| text.trim().parse::<u32>().ok();
    Some(number(width)? < number(min_width)? || number(height)? < number(min_height)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refusal(size: &str) -> String {
        format!("[hevc_vaapi @ 0x1] Hardware does not support encoding at size {size} (constraints: width 384-8192 height 128-4352).")
    }

    #[test]
    fn only_pictures_below_the_minimum_count() {
        assert!(too_small(&refusal("320x240")));
        assert!(too_small(&refusal("640x96")));
        assert!(!too_small(&refusal("9000x4320")));
        assert!(too_small(
            "InitializeEncoder failed: Frame Dimension less than the minimum supported value."
        ));
        assert!(!too_small(
            "Error while opening encoder - maybe incorrect parameters"
        ));
    }
}
