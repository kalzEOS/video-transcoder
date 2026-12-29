//! Spots FFmpeg messages saying part of the source could not be decoded. Used
//! to keep an original that would otherwise be deleted or replaced.

const SIGNS: &[&str] = &[
    "error while decoding",
    "Error submitting packet to decoder",
    "corrupt decoded frame",
    "corrupt input packet",
    "Packet corrupt",
    "concealing ",
    "Invalid NAL unit size",
    "Error splitting the input into NAL units",
    "decode_slice_header error",
    "hardware accelerator failed to decode",
    "Failed to end picture decode",
];

pub fn is_decode_error(line: &[u8]) -> bool {
    // Indented lines are stream metadata, which may contain any words.
    if line.first().is_none_or(|b| b.is_ascii_whitespace()) {
        return false;
    }
    let line = String::from_utf8_lossy(line);
    SIGNS.iter().any(|sign| line.contains(sign))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decoder_complaints_count_but_progress_and_titles_do_not() {
        assert!(is_decode_error(
            b"[h264 @ 0x1] error while decoding MB 0 16"
        ));
        assert!(is_decode_error(
            b"[mpegts @ 0x1] Packet corrupt (stream = 0)"
        ));
        assert!(!is_decode_error(b"frame=  24 fps=0.0 time=00:00:01.00"));
        assert!(!is_decode_error(
            b"    title           : concealing the truth"
        ));
    }
}
