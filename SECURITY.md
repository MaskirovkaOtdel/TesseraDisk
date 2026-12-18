# Security Policy

## Supported versions

TesseraDisk is pre-1.0. Security fixes land on the latest release and on `main`.

## Reporting a vulnerability

Please do not open a public issue for a security problem. Use GitHub's private vulnerability reporting (Security tab, "Report a vulnerability") on this repository, or contact the maintainer through their GitHub profile.

Include: affected version, platform (Windows / Linux / macOS), steps to reproduce, and impact. You should get an acknowledgement within a few days.

## Design notes

- Scanning is read-only: the scanner never modifies the filesystem.
- Cleanup actions are trash-only by default and always confirmed by the user.
- The Tauri capability set is intentionally minimal (`core:default`); any new permission needs a justification in its pull request.
