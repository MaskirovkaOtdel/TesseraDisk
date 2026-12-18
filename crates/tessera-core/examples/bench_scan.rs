//! Benchmark harness: build a fixture tree with a known number of files
//! and time a full `WalkerBackend` scan over it.
//!
//! Usage: `cargo run -p tessera-core --example bench_scan --release -- [file_count]`
//! The file count defaults to 50,000. The fixture lives in a temporary
//! directory and is removed when the run ends.

use std::env;
use std::fs;
use std::time::Instant;

use tessera_core::{ScanBackend, WalkerBackend};

fn main() {
    let file_count: usize = env::args()
        .nth(1)
        .and_then(|a| a.parse().ok())
        .unwrap_or(50_000);

    let tmp = tempfile::tempdir().expect("create temp dir");
    let root = tmp.path();

    // Fan out at 100 files per directory so no single directory gets huge.
    // File sizes cycle through 1..=977 bytes, like the integration fixture.
    let per_dir = 100usize;
    let dir_count = file_count.div_ceil(per_dir);
    let mut total_bytes: u64 = 0;
    let mut written: usize = 0;
    let build_start = Instant::now();
    for d in 0..dir_count {
        let dir = root.join(format!("dir{d:04}"));
        fs::create_dir(&dir).expect("create fixture dir");
        for f in 0..per_dir {
            if written >= file_count {
                break;
            }
            let size = (written % 977) + 1;
            // Sparse file with the exact logical length: the scanner reads
            // sizes from metadata, so there is no need to write real bytes.
            let file =
                fs::File::create(dir.join(format!("file{f:03}.dat"))).expect("create fixture file");
            file.set_len(size as u64).expect("size fixture file");
            total_bytes += size as u64;
            written += 1;
        }
    }
    println!(
        "fixture: {written} files, {total_bytes} bytes, built in {:?}",
        build_start.elapsed()
    );

    let backend = WalkerBackend::default();
    let start = Instant::now();
    let index = backend.scan(root, &|_| {}).expect("scan fixture");
    let elapsed = start.elapsed();

    let root_node = index.node(index.root_id().unwrap()).unwrap();
    assert_eq!(root_node.size_logical, total_bytes);
    let entries_per_sec = index.nodes.len() as f64 / elapsed.as_secs_f64();
    println!(
        "scan: {} files, {} bytes, {} nodes in {elapsed:?} ({entries_per_sec:.0} entries/sec)",
        written,
        total_bytes,
        index.nodes.len()
    );
}
