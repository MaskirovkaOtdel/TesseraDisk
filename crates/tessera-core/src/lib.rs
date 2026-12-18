//! TesseraDisk core: scanning and the Rust-owned arena index.
//!
//! This crate has no Tauri or UI dependencies. The desktop shell queries it
//! through sliced IPC calls; the full index never crosses the IPC boundary.

pub mod index;
pub mod scanner;

pub use index::{Index, Node, TreemapTile, NO_PARENT};
pub use scanner::{ScanBackend, ScanError, ScanProgress, WalkerBackend};
