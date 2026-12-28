//! Splitting HEVC SEI NAL units, so only HDR10+ messages move between encodes
//! and unrelated messages (timing, buffering) stay where they belong.

/// (payload type, payload) pairs of an SEI NAL, or None if it is malformed.
fn messages(nal: &[u8]) -> Option<Vec<(usize, Vec<u8>)>> {
    let mut rbsp = Vec::with_capacity(nal.len());
    let mut zeros = 0;
    for &byte in nal.get(2..)? {
        if zeros >= 2 && byte == 3 {
            zeros = 0;
            continue;
        }
        rbsp.push(byte);
        zeros = if byte == 0 { zeros + 1 } else { 0 };
    }
    while rbsp.last() == Some(&0) {
        rbsp.pop();
    }
    let mut pos = 0;
    let number = |pos: &mut usize| {
        let mut value = 0usize;
        loop {
            let byte = *rbsp.get(*pos)?;
            *pos += 1;
            value = value.checked_add(byte as usize)?;
            if byte != 255 {
                return Some(value);
            }
        }
    };
    let mut found = Vec::new();
    // A final lone 0x80 is the RBSP stop bit, not another message.
    while pos < rbsp.len() && rbsp[pos..] != [0x80] {
        let kind = number(&mut pos)?;
        let size = number(&mut pos)?;
        let end = pos.checked_add(size)?;
        found.push((kind, rbsp.get(pos..end)?.to_vec()));
        pos = end;
    }
    Some(found)
}

fn build(header: &[u8], messages: &[(usize, Vec<u8>)]) -> Vec<u8> {
    let mut rbsp = Vec::new();
    for (kind, payload) in messages {
        for mut value in [*kind, payload.len()] {
            while value >= 255 {
                rbsp.push(255);
                value -= 255;
            }
            rbsp.push(value as u8);
        }
        rbsp.extend_from_slice(payload);
    }
    rbsp.push(0x80);
    let mut nal = header.to_vec();
    let mut zeros = 0;
    for byte in rbsp {
        if zeros >= 2 && byte <= 3 {
            nal.push(3);
            zeros = 0;
        }
        nal.push(byte);
        zeros = if byte == 0 { zeros + 1 } else { 0 };
    }
    nal
}

/// Keep only the messages for which `keep` is true. The original bytes are
/// returned untouched when nothing has to be removed; None means nothing is left.
pub fn retain(nal: &[u8], keep: impl Fn(usize, &[u8]) -> bool) -> Option<Vec<u8>> {
    let Some(all) = messages(nal) else {
        return Some(nal.to_vec());
    };
    let total = all.len();
    let kept: Vec<_> = all.into_iter().filter(|(k, p)| keep(*k, p)).collect();
    if kept.len() == total {
        Some(nal.to_vec())
    } else if kept.is_empty() {
        None
    } else {
        Some(build(&nal[..2], &kept))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splitting_keeps_each_message_intact_through_escaping() {
        let timing = (1, vec![0, 0, 1, 7]);
        let dynamic = (4, vec![0xb5, 0, 0x3c, 0, 0, 2]);
        let nal = build(&[0x4e, 1], &[timing.clone(), dynamic.clone()]);
        for (wanted, expected) in [(4, &dynamic), (1, &timing)] {
            let kept = retain(&nal, |kind, _| kind == wanted).unwrap();
            assert_eq!(messages(&kept).unwrap(), [expected.clone()]);
        }
        assert_eq!(retain(&nal, |_, _| true).unwrap(), nal);
        assert!(retain(&nal, |_, _| false).is_none());
    }
}
