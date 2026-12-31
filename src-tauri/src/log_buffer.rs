//! Holds log lines written before the page is listening, so that start-up
//! messages reach the log panel. Adapted from obelisk-complex/histv-universal
//! (GPL-3.0).

use std::collections::VecDeque;
use std::sync::{Mutex, PoisonError};

/// Kept while nothing is listening; the oldest go first.
const LIMIT: usize = 500;

pub struct LogBuffer {
    /// Lines waiting for a listener; `None` once there is one.
    pending: Mutex<Option<VecDeque<String>>>,
}

impl LogBuffer {
    pub const fn new() -> Self {
        Self {
            pending: Mutex::new(Some(VecDeque::new())),
        }
    }

    pub fn log(&self, line: &str, emit: impl FnOnce(&str)) {
        // Held while emitting, so a new line cannot overtake the queued ones.
        let mut pending = self.pending.lock().unwrap_or_else(PoisonError::into_inner);
        match pending.as_mut() {
            Some(lines) => {
                if lines.len() == LIMIT {
                    lines.pop_front();
                }
                lines.push_back(line.to_string());
            }
            None => emit(line),
        }
    }

    /// Hands over the queued lines, oldest first. Later lines pass straight on.
    pub fn attach(&self, mut emit: impl FnMut(&str)) {
        let mut pending = self.pending.lock().unwrap_or_else(PoisonError::into_inner);
        for line in pending.take().into_iter().flatten() {
            emit(&line);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn early_lines_are_replayed_once_and_later_ones_pass_through() {
        let buffer = LogBuffer::new();
        let mut seen = Vec::new();
        buffer.log("a", |line| seen.push(line.to_string()));
        buffer.log("b", |line| seen.push(line.to_string()));
        assert!(seen.is_empty());
        buffer.attach(|line| seen.push(line.to_string()));
        buffer.attach(|line| seen.push(line.to_string()));
        buffer.log("c", |line| seen.push(line.to_string()));
        assert_eq!(seen, ["a", "b", "c"]);
    }

    #[test]
    fn only_the_newest_lines_wait_for_a_listener() {
        let buffer = LogBuffer::new();
        for number in 0..LIMIT + 2 {
            buffer.log(&number.to_string(), |_| {});
        }
        let mut seen = Vec::new();
        buffer.attach(|line| seen.push(line.to_string()));
        assert_eq!(seen.len(), LIMIT);
        assert_eq!(seen[0], "2");
    }
}
