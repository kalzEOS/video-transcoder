//! The "Custom Command" post-batch action.

/// Runs the user's command in the system shell without waiting for it.
pub fn run(command: &str) -> Result<(), String> {
    if command.trim().is_empty() {
        return Err("No custom command is set".into());
    }
    #[cfg(target_os = "windows")]
    let mut shell = {
        use std::os::windows::process::CommandExt;
        let mut shell = std::process::Command::new("cmd");
        // cmd does not understand Rust's quoting. With /S it removes only the
        // outer quotes added here and runs the rest exactly as typed.
        shell.raw_arg("/S /C").raw_arg(format!("\"{command}\""));
        shell
    };
    #[cfg(not(target_os = "windows"))]
    let mut shell = {
        let mut shell = std::process::Command::new("sh");
        shell.args(["-c", command]);
        // The AppImage's bundled libraries would break system programs.
        if std::env::var_os("APPDIR").is_some() {
            shell.env_remove("LD_LIBRARY_PATH");
        }
        shell
    };
    crate::ffmpeg::hide_window_std(&mut shell);
    let mut child = shell
        .spawn()
        .map_err(|e| format!("Failed to run the custom command: {e}"))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    #[test]
    fn the_command_really_runs_and_an_empty_one_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("ran");
        super::run(&format!("touch '{}'", marker.display())).unwrap();
        for _ in 0..100 {
            if marker.exists() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(marker.exists());
        assert!(super::run("   ").is_err());
    }
}
