# Changelog fragments

One file per ticket, `T-###.md`, or `<short-slug>.md` for work without a ticket. Don't edit `CHANGELOG.md`.

Start with `### Added — T-###` (or Changed, Deprecated, Removed, Fixed, Security), using the file's name as the id, then describe what shipped in user or developer terms. A file may hold several such sections. No other `#`, `##` or `###` headings.

`scripts/fold-changelog.sh <X.Y.Z> [--dry-run]` folds these into `CHANGELOG.md` when a release is cut, and deletes them.
