//! TesseraDisk desktop shell.
//!
//! Architecture rule: the scan index lives in Rust (`tessera-core`) and
//! never crosses the IPC boundary whole. The frontend pages through it with
//! sliced queries (`index_children`, `index_top_files`,
//! `index_extension_stats`) and holds only UI state.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::State;
use tessera_core::{Index, ScanBackend, WalkerBackend, NO_PARENT};

#[derive(Default)]
struct AppState {
    index: Arc<Mutex<Option<Index>>>,
    scanning: Arc<AtomicBool>,
    cancel: Arc<AtomicBool>,
}

#[derive(Serialize)]
struct NodeDto {
    id: u32,
    parent: Option<u32>,
    name: String,
    size_logical: u64,
    size_allocated: u64,
    mtime_unix: i64,
    is_dir: bool,
    children_count: u32,
}

#[derive(Serialize)]
struct ExtensionStatDto {
    extension: String,
    total_size: u64,
    count: u64,
}

/// Mirror of `tessera_core::TreemapTile`. `node_id` is `None` only for
/// the synthetic "Other" tile aggregating the capped-off children.
#[derive(Serialize)]
struct TreemapTileDto {
    node_id: Option<u32>,
    name: String,
    size_logical: u64,
    size_allocated: u64,
    is_dir: bool,
    children_count: u32,
}

fn to_dto(index: &Index, id: u32) -> Option<NodeDto> {
    index.node(id).map(|n| NodeDto {
        id,
        parent: if n.parent == NO_PARENT {
            None
        } else {
            Some(n.parent)
        },
        name: n.name.clone(),
        size_logical: n.size_logical,
        size_allocated: n.size_allocated,
        mtime_unix: n.mtime_unix,
        is_dir: n.is_dir,
        children_count: n.children_count,
    })
}

/// Start a scan of `root` on a background thread. Returns immediately;
/// poll `scan_status` / `index_children` for results.
#[tauri::command]
fn scan_start(root: String, state: State<'_, AppState>) -> Result<(), String> {
    if state.scanning.swap(true, Ordering::SeqCst) {
        return Err("a scan is already running".to_string());
    }
    state.cancel.store(false, Ordering::SeqCst);

    let index_slot = Arc::clone(&state.index);
    let scanning = Arc::clone(&state.scanning);
    let cancel = Arc::clone(&state.cancel);
    std::thread::spawn(move || {
        let backend = WalkerBackend::new(Arc::clone(&cancel));
        let result = backend.scan(&PathBuf::from(root), &|_progress| {});
        if let Ok(index) = result {
            if let Ok(mut slot) = index_slot.lock() {
                *slot = Some(index);
            }
        }
        scanning.store(false, Ordering::SeqCst);
    });
    Ok(())
}

#[tauri::command]
fn scan_cancel(state: State<'_, AppState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn scan_status(state: State<'_, AppState>) -> bool {
    state.scanning.load(Ordering::SeqCst)
}

/// One page of children for `node_id` (defaults to the root), sorted by
/// size descending as provided by the core index.
#[tauri::command]
fn index_children(
    node_id: Option<u32>,
    offset: usize,
    limit: usize,
    state: State<'_, AppState>,
) -> Vec<NodeDto> {
    let guard = match state.index.lock() {
        Ok(g) => g,
        Err(_) => return Vec::new(),
    };
    let Some(index) = guard.as_ref() else {
        return Vec::new();
    };
    let Some(root) = index.root_id() else {
        return Vec::new();
    };
    let parent = node_id.unwrap_or(root);
    index
        .children_of(parent)
        .into_iter()
        .skip(offset)
        .take(limit)
        .filter_map(|id| to_dto(index, id))
        .collect()
}

/// A single node by id (defaults to the root), for headers and totals.
#[tauri::command]
fn index_node(node_id: Option<u32>, state: State<'_, AppState>) -> Option<NodeDto> {
    let guard = state.index.lock().ok()?;
    let index = guard.as_ref()?;
    let id = match node_id {
        Some(id) => id,
        None => index.root_id()?,
    };
    to_dto(index, id)
}

/// Treemap tiles for one directory (defaults to the root), capped at
/// `max_tiles` entries (clamped to 1..=1000) with the tail folded into
/// a single "Other" tile by the core index.
#[tauri::command]
fn index_treemap(
    node_id: Option<u32>,
    max_tiles: usize,
    state: State<'_, AppState>,
) -> Vec<TreemapTileDto> {
    let guard = match state.index.lock() {
        Ok(g) => g,
        Err(_) => return Vec::new(),
    };
    let Some(index) = guard.as_ref() else {
        return Vec::new();
    };
    let Some(root) = index.root_id() else {
        return Vec::new();
    };
    let parent = node_id.unwrap_or(root);
    index
        .treemap_tiles(parent, max_tiles.clamp(1, 1000))
        .into_iter()
        .map(|t| TreemapTileDto {
            node_id: t.node_id,
            name: t.name,
            size_logical: t.size_logical,
            size_allocated: t.size_allocated,
            is_dir: t.is_dir,
            children_count: t.children_count,
        })
        .collect()
}

#[tauri::command]
fn index_top_files(limit: usize, state: State<'_, AppState>) -> Vec<NodeDto> {
    let guard = match state.index.lock() {
        Ok(g) => g,
        Err(_) => return Vec::new(),
    };
    let Some(index) = guard.as_ref() else {
        return Vec::new();
    };
    index
        .top_files(limit)
        .into_iter()
        .filter_map(|id| to_dto(index, id))
        .collect()
}

#[tauri::command]
fn index_extension_stats(state: State<'_, AppState>) -> Vec<ExtensionStatDto> {
    let guard = match state.index.lock() {
        Ok(g) => g,
        Err(_) => return Vec::new(),
    };
    let Some(index) = guard.as_ref() else {
        return Vec::new();
    };
    index
        .extension_stats()
        .into_iter()
        .map(|(extension, total_size, count)| ExtensionStatDto {
            extension,
            total_size,
            count,
        })
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            scan_start,
            scan_cancel,
            scan_status,
            index_children,
            index_node,
            index_treemap,
            index_top_files,
            index_extension_stats
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
