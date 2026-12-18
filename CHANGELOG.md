# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0](https://github.com/MaskirovkaOtdel/TesseraDisk/compare/tesseradisk-v0.1.0...tesseradisk-v0.2.0) (2026-12-18)


### Features

* add Tauri app icons ([3c73ff6](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/3c73ff6aa2e986d21f216972ecb12ce96062246b))
* **core:** S1 scanner core - mtime, 100k fixture tests, bench harness ([fff4885](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/fff48850d7bb62eb1f667f41f3fb07488d5fb48e))
* **core:** S1 scanner core - mtime, 100k fixture tests, bench harness ([b98a2f6](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/b98a2f6e21738baf92ad8aea6d13afef0d6560aa))
* initial TesseraDisk scaffold ([488ecc9](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/488ecc9782b89d7b641f7870f93009d7f0a95d36))

## [Unreleased]

### Added

- Initial scaffold: `tessera-core` scanner (jwalk parallel walker) and arena index with sliced queries, Tauri 2 shell with paged IPC commands, React shell with scan/tree UI and treemap placeholder.
- CI (Rust core matrix on Windows/Linux/macOS, frontend, Tauri check), CodeQL, and release-please workflows.
