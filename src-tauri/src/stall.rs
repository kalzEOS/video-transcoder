//! Notices an FFmpeg run that has stopped making progress, so one stuck file
//! cannot hold up the whole queue.

use std::time::{Duration, Instant};

pub const LIMIT: Duration = Duration::from_secs(600);

pub struct StallWatch {
    position: (u64, u64),
    since: Instant,
}

impl StallWatch {
    pub fn new(now: Instant) -> Self {
        Self {
            position: (0, 0),
            since: now,
        }
    }

    /// True once neither the time nor the frame count has moved for `LIMIT`.
    /// Time spent paused does not count.
    pub fn stalled(&mut self, secs: f64, frames: u64, paused: bool, now: Instant) -> bool {
        let position = (secs.to_bits(), frames);
        if paused || position != self.position {
            self.position = position;
            self.since = now;
        }
        now.duration_since(self.since) >= LIMIT
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_long_unpaused_standstill_counts() {
        let start = Instant::now();
        let mut watch = StallWatch::new(start);
        let at = |seconds| start + Duration::from_secs(seconds);
        assert!(!watch.stalled(1.0, 24, false, at(100)));
        assert!(!watch.stalled(1.0, 24, false, at(699)));
        assert!(!watch.stalled(1.0, 24, true, at(900)));
        assert!(!watch.stalled(1.0, 24, false, at(1499)));
        assert!(watch.stalled(1.0, 24, false, at(1500)));
        assert!(!watch.stalled(2.0, 48, false, at(1501)));
    }
}
