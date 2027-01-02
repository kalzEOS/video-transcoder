//! The in-app updater. Only the AppImage and the Windows download can replace
//! themselves; other copies are just told about new versions.
#![cfg_attr(not(feature = "downloader"), allow(dead_code))]

#[cfg(feature = "downloader")]
mod install;
pub mod release;
mod swap;

#[cfg(feature = "custom-protocol")]
pub mod commands;
