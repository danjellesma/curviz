# Changelog

Notable changes to curviz are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Until 1.0, a minor version may break the command
line or the cache format.

## [Unreleased]

### Added

- `curviz s3://bucket/path` opens an export straight from S3, with `--profile` and `--region`. It
  needs the `s3` extra (`uvx "curviz[s3]" s3://…`). Only the files of the latest refresh are
  downloaded, and they are deleted once summarized. An unchanged export reuses its cached summary.
  The URL can also name an access point.
- Click a month in the Overview trend or a day in the Trends calendar to show only that
  period, and click a bar or table row in the movers cards to filter by it.
- Click a resource to see its full ID, account, change and monthly costs. Filtering by its
  service is now a button there.
- The Breakdown "Other" tile opens to show the values it holds.
- "Compact rows", in a table's ⋯ menu, makes every table denser.
- Keyboard shortcuts: `/` focuses the tab's search field, `f` opens "+ Filter".
- `curviz --version` prints the installed version.

### Changed

- New look: a navy header on every tab, and an Overview that opens with the total and its
  monthly trend. The trend now shows one bar per month, each with its total, and the selected
  months highlighted; the split by service is in the tooltip and the table.
- The stacked bars in Explorer and Compute show their total, for up to 14 bars. Hiding a series in
  the legend updates it.
- Ranked lists (top services, accounts and tag values) have thinner bars with values lined up in
  a column, and the full row is clickable. On Overview they also show the change against the
  previous period.
- Darker, bluer dark theme.
- Text uses the Geist font, which ships with curviz, so the page looks the same on every
  computer.
- The browser's Back button undoes filter, date range, measure and view changes, not only tab
  changes.
- The filter bar stays visible while scrolling, the header is more compact, the page uses wide
  screens, and tabs are grouped.
- Charts with few periods draw wider bars, and the movers charts no longer leave half the plot
  empty when every change goes the same way.
- The note under the Breakdown treemap says that tile totals leave out credits and other negative
  spend, which is why they can be higher than on other tabs.
- Named Breakdown tiles without a series color no longer look like "Other".
- Large tables, such as the Explorer cost table grouped by usage type, draw and search faster.
- The Explorer cost table shows the 50 largest values first, with "Show all" for the rest. Printed
  pages, reports saved as PDF and CSV files still hold every row.
- The Resources tab no longer downloads the id of every resource with each request, so it stays
  fast on an export with many resources.
- The "Table" button of a card is filled and ticked while the table is showing, the Overview
  trend table has a total row, and the "+ Filter" value list uses the height of the window.

### Fixed

- The "Table" button of the Top services and Top accounts cards on the Overview can be clicked
  with the mouse.
- The tick in the date range and card menus and the cross on a filter chip are drawn by curviz.
  They showed as an empty box on a computer without a symbol font.
- The costs beside the values in "+ Filter" are for the selected date range. They were for the
  whole export, so they did not match the page.
- Excluding a value now narrows an include filter on the same dimension. Together they showed
  everything except the excluded value, for example after drilling into a service in Breakdown
  with another service excluded. Saved links and reports that combine both show new totals.
- When the previous period was negative (more credits than cost), the percent change on the
  Overview total and in the Resources tab had the wrong sign, for example "▲ $150 (−150%)".
- The Compute tab's instance type picker lists only EC2 instance types, with their cost in the
  selected range and filters. It also offered types of other services, such as `db.r5.large`,
  which left the tab empty, and showed costs for the whole export.
- After "Apply" in the Compute tab's instance type picker, keyboard focus returns to its button
  instead of being lost.
- The net measure is no longer offered, as $0, for an account without discounts, whose export has
  the net columns but no values in them.
- Changes show a plus sign for increases in the Resources and movers tables and tooltips.
- Region is filled in for data transfer, global services and other lines without
  `product_region_code`, from the other columns that name it. These lines were under "(none)".
- Empty values and missing values in an export now share one "(none)" group instead of showing as
  two.
- Fees and taxes dated outside their billing period count in the month they are billed in, so a
  month's total matches its bill.
- With a filter on, the Resources "Change" column and monthly trend ignored the filter for
  earlier months.
- The unused part of a monthly reservation fee is spread over every day of the month. The last day
  was left out.
- The Compute chart shows the 8 largest EC2 instance types of the whole export. Usage without an instance type and
  other services' instance types no longer take two of those places.
- Tooltips no longer cover the bar they describe.
- Opening an old link explains that it has expired instead of showing "bad token".
- When the data cannot be loaded, the page no longer shows "Loading…" below the error.
- The Tag coverage tooltip uses the color of the bar and shows its share.
- Drilling into the Breakdown treemap no longer leaves old labels on the chart.
- The demo's tag keys start with `user_`, as they do in a CUR 2.0 export.
- On a narrower window the Overview trend names every month that fits, the Commitments table fits
  its card, and the numbers in a row of tiles stay in line.
- Rounded amounts always have three digits ("$3.10M" next to "$3.25M").
- Charts shrink with the window instead of overflowing it.
- The demo's pricing terms for Spot, Savings Plans and tax match a CUR 2.0 export.
- Numeric column headers line up with their values.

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
