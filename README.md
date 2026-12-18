# TesseraDisk

A fast, cross-platform disk space analyzer in the WinDirStat / WizTree class - for Windows, Linux and macOS. Scan a drive or folder, see where the space went (treemap, ranked tree, extension stats, largest files), and clean up safely: trash-only, never hard delete by default.

## Stack

- Tauri 2.13.1 desktop shell
- Rust core (`tessera-core`, standalone crate, no UI dependencies)
- React 19.3.1 + TypeScript strict + Vite 7 frontend

## Architecture rules

- **Rust-owned index.** A scan builds one arena index in Rust. Every view derives from it, so sizes can never go stale between views.
- **Sliced IPC.** The full index never crosses the Tauri IPC boundary. The frontend pages through it with queries (`index_children`, `index_top_files`, `index_extension_stats`) and holds only UI state (selection, expansion, filters).
- **Canvas treemap.** The treemap is a squarified layout drawn on canvas (slice S3). No DOM tiles - DOM nodes do not survive a full-drive scan.
- **Scanner behind a trait.** `ScanBackend` has one implementation today (`WalkerBackend`, parallel walk via jwalk). A Windows NTFS MFT backend can land later behind the same trait and produce the same index.
- **Safe actions.** Scanning is read-only. Cleanup actions (later slices) are trash-only and reversible, with a copy-plus-delete fallback for cross-device moves.

## Development

Prerequisites: Rust (stable, >= 1.92), Node 20+, and the Tauri platform prerequisites for your OS (see https://tauri.app/start/prerequisites/).

```sh
npm install
npm run tauri dev     # run the app
npm test              # frontend unit tests (vitest)
npm run build         # type-check + frontend build
cargo test -p tessera-core   # core tests
```

## Layout

- `crates/tessera-core/` - scanner + arena index, pure Rust
- `src-tauri/` - Tauri shell: commands and app state only
- `src/` - React frontend: a thin view over the Rust index

## Status

Scaffold (S1 in progress). Slices: S1 scanner core, S2 read-only views, S3 treemap, S4 safe actions, S5 release.

## License

MIT - see LICENSE.
