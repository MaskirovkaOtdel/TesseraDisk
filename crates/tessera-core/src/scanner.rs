//! Scan backends. A backend turns a root path into an [`Index`].
//!
//! v1 ships [`WalkerBackend`] (parallel filesystem walk via `jwalk`). A
//! future NTFS MFT backend on Windows implements the same trait and produces
//! the same index, so WizTree-class speed is an upgrade, not a rewrite.

use std::collections::HashMap;
use std::fmt;
use std::fs::Metadata;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::UNIX_EPOCH;

use jwalk::WalkDir;

use crate::index::{Index, NO_PARENT};

#[derive(Debug, Clone, Default)]
pub struct ScanProgress {
    pub entries_seen: u64,
    pub current_path: String,
}

#[derive(Debug)]
pub enum ScanError {
    Cancelled,
    RootNotFound(PathBuf),
    Io(String),
}

impl fmt::Display for ScanError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ScanError::Cancelled => write!(f, "scan cancelled"),
            ScanError::RootNotFound(p) => write!(f, "scan root not found: {}", p.display()),
            ScanError::Io(msg) => write!(f, "scan io error: {msg}"),
        }
    }
}

impl std::error::Error for ScanError {}

pub trait ScanBackend {
    fn scan(&self, root: &Path, progress: &dyn Fn(ScanProgress)) -> Result<Index, ScanError>;
}

/// Parallel filesystem walker. Does not follow symlinks. Unreadable entries
/// are collected into `Index::errors` instead of aborting the scan.
pub struct WalkerBackend {
    cancel: Arc<AtomicBool>,
}

impl Default for WalkerBackend {
    fn default() -> Self {
        Self::new(Arc::new(AtomicBool::new(false)))
    }
}

impl WalkerBackend {
    pub fn new(cancel: Arc<AtomicBool>) -> Self {
        Self { cancel }
    }

    /// Shared handle so callers can flip the cancel flag mid-scan.
    pub fn cancel_flag(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.cancel)
    }

    fn cancelled(&self) -> bool {
        self.cancel.load(Ordering::Relaxed)
    }
}

struct RawEntry {
    path: PathBuf,
    is_dir: bool,
    size_logical: u64,
    mtime_unix: i64,
}

/// Modification time as seconds since the Unix epoch.
/// Returns 0 when the metadata carries no usable mtime; times before the
/// epoch come back negative.
fn mtime_unix_of(metadata: &Metadata) -> i64 {
    match metadata.modified() {
        Ok(t) => match t.duration_since(UNIX_EPOCH) {
            Ok(d) => d.as_secs() as i64,
            Err(e) => -(e.duration().as_secs() as i64),
        },
        Err(_) => 0,
    }
}

/// Allocated size. Scaffold rule: fall back to the logical size.
/// Later slice: platform-correct values (cluster rounding on Windows,
/// `blocks * 512` via `MetadataExt` on Unix, APFS clone awareness on macOS)
/// behind this one function, per platform cfg.
fn allocated_size(logical: u64, _is_dir: bool) -> u64 {
    logical
}

impl ScanBackend for WalkerBackend {
    fn scan(&self, root: &Path, progress: &dyn Fn(ScanProgress)) -> Result<Index, ScanError> {
        if !root.exists() {
            return Err(ScanError::RootNotFound(root.to_path_buf()));
        }

        // Phase 1: parallel walk, collecting raw entries plus non-fatal
        // errors. jwalk yields parents before children within each directory
        // stream, but with parallel iteration the global order is not a
        // valid arena order, so phase 2 sorts by depth before inserting.
        let mut raw: Vec<RawEntry> = Vec::new();
        let mut errors: Vec<String> = Vec::new();
        let mut seen: u64 = 0;

        for entry in WalkDir::new(root).follow_links(false).skip_hidden(false) {
            if self.cancelled() {
                return Err(ScanError::Cancelled);
            }
            match entry {
                Ok(e) => {
                    seen += 1;
                    if seen % 512 == 0 {
                        progress(ScanProgress {
                            entries_seen: seen,
                            current_path: e.path().to_string_lossy().into_owned(),
                        });
                    }
                    if e.path() == root {
                        continue; // root node is created explicitly below
                    }
                    let is_dir = e.file_type().is_dir();
                    let metadata = e.metadata().ok();
                    let size_logical = if is_dir {
                        0
                    } else {
                        metadata.as_ref().map(|m| m.len()).unwrap_or(0)
                    };
                    let mtime_unix = metadata.as_ref().map(mtime_unix_of).unwrap_or(0);
                    raw.push(RawEntry {
                        path: e.path(),
                        is_dir,
                        size_logical,
                        mtime_unix,
                    });
                }
                Err(err) => {
                    errors.push(err.to_string());
                }
            }
        }

        if self.cancelled() {
            return Err(ScanError::Cancelled);
        }

        // Phase 2: build the arena index. Sorting by depth (component count)
        // guarantees every parent is inserted before its children.
        raw.sort_by(|a, b| {
            a.path
                .components()
                .count()
                .cmp(&b.path.components().count())
                .then_with(|| a.path.cmp(&b.path))
        });

        let mut index = Index::new();
        index.errors = errors;
        let root_name = root
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| root.to_string_lossy().into_owned());
        let root_mtime = std::fs::metadata(root).map(|m| mtime_unix_of(&m)).unwrap_or(0);
        let root_id = index.add_node(NO_PARENT, root_name, 0, 0, root_mtime, true);
        let mut ids: HashMap<PathBuf, u32> = HashMap::new();
        ids.insert(root.to_path_buf(), root_id);

        for entry in raw {
            if self.cancelled() {
                return Err(ScanError::Cancelled);
            }
            let parent_path = entry
                .path
                .parent()
                .ok_or_else(|| ScanError::Io(format!("no parent for {}", entry.path.display())))?;
            let parent_id = *ids.get(parent_path).ok_or_else(|| {
                ScanError::Io(format!("parent not indexed for {}", entry.path.display()))
            })?;
            let name = entry
                .path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| entry.path.to_string_lossy().into_owned());
            let id = index.add_node(
                parent_id,
                name,
                entry.size_logical,
                allocated_size(entry.size_logical, entry.is_dir),
                entry.mtime_unix,
                entry.is_dir,
            );
            if entry.is_dir {
                ids.insert(entry.path, id);
            }
        }

        index.compute_aggregates();
        progress(ScanProgress {
            entries_seen: seen,
            current_path: String::new(),
        });
        Ok(index)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::io::Write;

    fn write_file(path: &Path, bytes: usize) {
        let mut f = fs::File::create(path).unwrap();
        f.write_all(&vec![b'x'; bytes]).unwrap();
    }

    fn sample_tree() -> tempfile::TempDir {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        write_file(&root.join("a.txt"), 100);
        write_file(&root.join("b.log"), 50);
        fs::create_dir(root.join("sub")).unwrap();
        write_file(&root.join("sub").join("c.txt"), 200);
        write_file(&root.join("sub").join("d.bin"), 10);
        tmp
    }

    #[test]
    fn walker_scan_aggregates_match_known_tree() {
        let tmp = sample_tree();
        let backend = WalkerBackend::default();
        let idx = backend.scan(tmp.path(), &|_| {}).unwrap();
        let root = idx.node(idx.root_id().unwrap()).unwrap();
        assert_eq!(root.size_logical, 360);
        let names: Vec<&str> = idx
            .children_of(idx.root_id().unwrap())
            .iter()
            .map(|&id| idx.node(id).unwrap().name.as_str())
            .collect();
        assert_eq!(names, vec!["sub", "a.txt", "b.log"]);
        assert_eq!(idx.top_files(1).len(), 1);
        assert_eq!(
            idx.node(idx.top_files(1)[0]).unwrap().name,
            "c.txt"
        );
        assert_eq!(idx.extension_stats()[0], ("txt".to_string(), 300, 2));
        let a_txt = idx
            .nodes
            .iter()
            .find(|n| n.name == "a.txt")
            .expect("a.txt exists");
        assert!(
            a_txt.mtime_unix > 0,
            "scanned files carry their filesystem mtime, got {}",
            a_txt.mtime_unix
        );
    }

    #[test]
    fn cancelled_scan_errors() {
        let tmp = sample_tree();
        let flag = Arc::new(AtomicBool::new(true));
        let backend = WalkerBackend::new(flag);
        let result = backend.scan(tmp.path(), &|_| {});
        assert!(matches!(result, Err(ScanError::Cancelled)));
    }

    #[test]
    fn missing_root_errors() {
        let backend = WalkerBackend::default();
        let result = backend.scan(Path::new("/definitely/not/a/real/path"), &|_| {});
        assert!(matches!(result, Err(ScanError::RootNotFound(_))));
    }
}
