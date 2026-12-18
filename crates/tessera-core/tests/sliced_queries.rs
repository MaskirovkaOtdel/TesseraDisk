//! Sliced-query payload bounds on a 100k-file fixture (slice S2).
//!
//! The design rule under test: the frontend never receives the whole
//! index. It pages through `children_of` with skip/take, asks for a
//! bounded `top_files(limit)` and a small `extension_stats` list, so the
//! payload of any single query stays bounded no matter how large the
//! scanned tree grows. This test builds the same 100k-file fixture as
//! `scan_fixture.rs` and asserts those bounds, including a hard byte cap
//! on one serialized 100-entry page.

use std::fs;
use std::path::{Path, PathBuf};

use tessera_core::{ScanBackend, WalkerBackend};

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
fn sliced_queries_stay_bounded_on_100k_fixture() {
    // 100 dirs x 100 subdirs x 10 files = 100,000 files, 110,101 nodes.
    let tmp = fixture_dir();
    build_fixture(tmp.path(), 100, 100, 10);

    let backend = WalkerBackend::default();
    let idx = backend
        .scan(tmp.path(), &|_| {})
        .expect("100k-file scan completes");
    assert!(
        idx.nodes.len() >= 100_000,
        "expected at least 100k nodes, got {}",
        idx.nodes.len()
    );
    assert!(idx.errors.is_empty(), "unexpected scan errors: {:?}", idx.errors);

    // The widest directory (the root and every top-level dir tie at 100
    // children). Paging through it with skip/take must yield exactly the
    // requested page sizes, never the whole child list at once.
    let (widest_id, widest_children) = idx
        .nodes
        .iter()
        .enumerate()
        .max_by_key(|(_, n)| n.children_count)
        .map(|(id, n)| (id as u32, n.children_count as usize))
        .expect("index has nodes");
    assert_eq!(widest_children, 100);

    let children = idx.children_of(widest_id);
    assert_eq!(children.len(), widest_children);
    let page: Vec<u32> = children.iter().copied().skip(0).take(25).collect();
    assert_eq!(page.len(), 25, "first page must be exactly the page size");
    let last_page: Vec<u32> = children.iter().copied().skip(75).take(25).collect();
    assert_eq!(last_page.len(), 25, "last page must be exactly the page size");
    let full_page: Vec<u32> = children.iter().copied().skip(0).take(100).collect();
    assert_eq!(full_page.len(), 100);

    // Top files is bounded by the requested limit.
    assert_eq!(idx.top_files(100).len(), 100);

    // Extension stats stay small: every fixture file is ".dat", so there
    // is exactly one distinct extension no matter the file count.
    let stats = idx.extension_stats();
    assert!(
        stats.len() <= 1,
        "extension stats must not grow with file count, got {} entries",
        stats.len()
    );
    assert_eq!(stats.len(), 1);
    assert_eq!(stats[0].0, "dat");
    assert_eq!(stats[0].2, 100_000);

    // One 100-entry page, serialized the way an IPC DTO page would be,
    // stays under 16 KiB even though the index holds 110k nodes.
    let page_tuples: Vec<(&str, u64, u64, i64)> = full_page
        .iter()
        .map(|&id| {
            let n = idx.node(id).expect("child node exists");
            (n.name.as_str(), n.size_logical, n.size_allocated, n.mtime_unix)
        })
        .collect();
    let json = serde_json::to_string(&page_tuples).expect("page serializes to JSON");
    assert!(
        json.len() < 16 * 1024,
        "100-entry page payload must stay under 16 KiB, got {} bytes",
        json.len()
    );
}
