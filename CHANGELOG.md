# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.4.0](https://github.com/MaskirovkaOtdel/TesseraDisk/compare/tesseradisk-v0.3.0...tesseradisk-v0.4.0) (2026-12-18)


### Features

* **ui:** S3 canvas treemap - squarified layout, drill-down, hover tooltip ([ec88f3f](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/ec88f3f18f6b0692881b96ce147cc2a3f81c37d5))

## [0.3.0](https://github.com/MaskirovkaOtdel/TesseraDisk/compare/tesseradisk-v0.2.0...tesseradisk-v0.3.0) (2026-12-18)


### Features

* **ui:** S2 read-only views - tree percentages, extension and top-files panels ([e8b6094](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/e8b60945cc4f7d9da0e03957ca64e0f22319d351))
* **ui:** S2 read-only views - tree percentages, extension and top-files panels ([54ebbf0](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/54ebbf0ea8eb2266d70891928931065b4ce80479))


### Bug Fixes

* **ci:** accept app/github-actions author in auto-release ([8bd6bb9](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/8bd6bb90f2dee4d90fed79b8f277829570a3d666))

## [0.2.0](https://github.com/MaskirovkaOtdel/TesseraDisk/compare/tesseradisk-v0.1.0...tesseradisk-v0.2.0) (2026-12-18)


### Features

* add Tauri app icons ([3c73ff6](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/3c73ff6aa2e986d21f216972ecb12ce96062246b))
* **core:** S1 scanner core - mtime, 100k fixture tests, bench harness ([fff4885](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/fff48850d7bb62eb1f667f41f3fb07488d5fb48e))
* initial TesseraDisk scaffold ([488ecc9](https://github.com/MaskirovkaOtdel/TesseraDisk/commit/488ecc9782b89d7b641f7870f93009d7f0a95d36))

## [Unreleased]

### Added

- Initial scaffold: `tessera-core` scanner (jwalk parallel walker) and arena index with sliced queries, Tauri 2 shell with paged IPC commands, React shell with scan/tree UI and treemap placeholder.
- CI (Rust core matrix on Windows/Linux/macOS, frontend, Tauri check), CodeQL, and release-please workflows.
