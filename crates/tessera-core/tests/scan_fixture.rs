//! Fixture-scale integration tests for `WalkerBackend`.
//!
//! These build real trees on disk with known file sizes, so the expected
//! node counts and aggregate bytes are computed independently of the
//! scanner and compared against the index it produces.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;

use tessera_core::{ScanBackend, ScanError, ScanProgress, WalkerBackend};

/// Create a file with logical length `size` via `set_len`.
/// The scanner measures files through metadata (`len`, mtime, file type),
/// which a sparse file reports identically to a fully written one, so the
/// fixture stays fast and light even at 100k files.
fn write_sized(path: &Path, size: usize) {
    let f = fs::File::create(path).unwrap();
    f.set_len(size as u64).unwrap();
}

/// Root directory for a fixture tree.
///
/// Deliberately NOT the system temp dir: some sandboxes cap the number of
/// files a tmpfs `/tmp` can hold well below 100k (observed EPERM after
/// roughly 64k files), while the disk-backed workspace target dir takes
/// the full fixture. `TempDir` cleanup still applies on drop.
fn fixture_dir() -> tempfile::TempDir {
    let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/test-fixtures");
    fs::create_dir_all(&base).unwrap();
    tempfile::tempdir_in(base).unwrap()
}

/// Build `dirs` top-level dirs, each with `subs` subdirs, each with
/// `files` files. File sizes are deterministic and varying
/// (1..=977 bytes, cycling). Returns the total bytes written.
fn build_fixture(root: &Path, dirs: usize, subs: usize, files: usize) -> u64 {
    let mut counter: usize = 0;
    let mut total: u64 = 0;
    for d in 0..dirs {
        let dir = root.join(format!("dir{d:03}"));
        fs::create_dir(&dir).unwrap();
        for s in 0..subs {
            let sub = dir.join(format!("sub{s:03}"));
            fs::create_dir(&sub).unwrap();
            for f in 0..files {
                let size = (counter % 977) + 1;
                write_sized(&sub.join(format!("file{f:02}.dat")), size);
                total += size as u64;
                counter += 1;
            }
        }
    }
    total
}

#[test]
fn scan_of_100k_file_fixture_completes_with_exact_aggregates() {
    // 100 dirs x 100 subdirs x 10 files = 100,000 files.
    let tmp = fixture_dir();
    let total_bytes = build_fixture(tmp.path(), 100, 100, 10);

    let backend = WalkerBackend::default();
    let idx = backend
        .scan(tmp.path(), &|_| {})
        .expect("100k-file scan completes");

    let file_count = idx.nodes.iter().filter(|n| !n.is_dir).count();
    let dir_count = idx.nodes.iter().filter(|n| n.is_dir).count();
    assert_eq!(file_count, 100_000);
    // 100 top dirs + 10,000 subdirs + the root itself.
    assert_eq!(dir_count, 10_101);
    assert_eq!(idx.nodes.len(), 110_101);

    let root = idx.node(idx.root_id().unwrap()).unwrap();
    assert_eq!(root.size_logical, total_bytes);
    assert_eq!(root.size_allocated, total_bytes);
    assert!(idx.errors.is_empty(), "unexpected scan errors: {:?}", idx.errors);
}

#[test]
fn scan_cancelled_mid_run_via_progress_callback() {
    // 200 dirs x 1 subdir x 100 files = 20,000 files: comfortably more
    // than the 512-entry progress interval, so the first progress call
    // happens well before the walk finishes.
    let tmp = fixture_dir();
    build_fixture(tmp.path(), 200, 1, 100);

    let cancel = Arc::new(AtomicBool::new(false));
    let backend = WalkerBackend::new(Arc::clone(&cancel));

    let progress_calls = Arc::new(AtomicUsize::new(0));
    let cancel_in_cb = Arc::clone(&cancel);
    let calls_in_cb = Arc::clone(&progress_calls);
    let progress = move |_p: ScanProgress| {
        calls_in_cb.fetch_add(1, Ordering::SeqCst);
        cancel_in_cb.store(true, Ordering::SeqCst);
    };

    let result = backend.scan(tmp.path(), &progress);
    assert!(
        progress_calls.load(Ordering::SeqCst) >= 1,
        "cancel must come from a mid-run progress call"
    );
    assert!(
        matches!(result, Err(ScanError::Cancelled)),
        "expected Err(Cancelled), got {result:?}"
    );
}
