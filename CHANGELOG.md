# Changelog

Notable changes to curviz are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Until 1.0, a minor version may break the command
line or the cache format.

## [Unreleased]

## [0.1.0] - 2026-12-20

The first release.

### Added

- `curviz <path>` serves a local web page over AWS CUR 2.0 Parquet files: Overview, Explorer,
  Breakdown, Trends, Tags, Resources, Discounts, Commitments, Reports and Data tabs, with light
  and dark themes and view state in the URL.
- Input from a Parquet file, a folder, a CUR 2.0 export folder (manifest-aware), a legacy CUR
  Parquet export or a CURGen run, with clear errors for files it cannot read.
- Cost measures: unblended, net, amortized and net amortized (the default).
- A daily summary cache, keyed by file path, size and modification time. The five most
  recently used summaries are kept.
- `curviz --demo` generates and opens a deterministic 13-month demo export.
- CSV, clipboard, PNG and print exports from tables and charts in the web page.
- Licensed under Apache-2.0. Third-party licenses are in `THIRD_PARTY_LICENSES.txt`.

[Unreleased]: https://github.com/danjellesma/curviz/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/danjellesma/curviz/releases/tag/v0.1.0
