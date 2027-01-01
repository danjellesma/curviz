<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/curviz-logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/curviz-logo-light.svg">
    <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/curviz-logo-light.svg" alt="CURViz" width="380">
  </picture>
</p>

<p align="center">
  Look at AWS Cost and Usage Report files on your own machine. Nothing is uploaded.<br>
  <strong>Runs locally</strong> · <strong>Parquet + DuckDB</strong> · <strong>No telemetry</strong>
</p>

<p align="center">
  <a href="https://pypi.org/project/curviz/"><img src="https://img.shields.io/pypi/v/curviz?label=pypi&color=e07c3e" alt="PyPI version"></a>
  <a href="https://pypi.org/project/curviz/"><img src="https://img.shields.io/python/required-version-toml?tomlFilePath=https%3A%2F%2Fraw.githubusercontent.com%2Fdanjellesma%2Fcurviz%2Fmain%2Fpyproject.toml&label=python" alt="Python version"></a>
  <a href="https://github.com/danjellesma/curviz/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://img.shields.io/github/actions/workflow/status/danjellesma/curviz/ci.yml?branch=main&label=CI&logo=github" alt="CI status"></a>
  <a href="https://github.com/danjellesma/curviz/blob/main/LICENSE"><img src="https://img.shields.io/github/license/danjellesma/curviz?label=license" alt="License: Apache-2.0"></a>
</p>

You've been handed a folder of AWS Cost and Usage Report (CUR) files and asked to check a
number or pull something out of them. They're compressed Parquet files: Excel can't open them,
and they're far too large for a spreadsheet anyway.

Instead of cobbling together tools, point curviz at the folder:

```bash
uvx curviz ./cur-export
```

A familiar interface for exploring costs opens in your browser. curviz is free, open source and
completely local: nothing is uploaded. It can also read an export
[straight from S3](#open-an-export-in-s3).

<p align="center">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/how-it-works.svg" alt="How curviz works: a folder of raw Parquet files, one command, curviz ./cur-export, and a dashboard in the browser with the total cost, a monthly trend, the top services and daily cost. It runs locally and nothing is uploaded. Shown with the generated demo data.">
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/overview-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/overview-light.png">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/overview-light.png" alt="The curviz Overview tab: the total cost, a 12-month bar chart with the selected months highlighted, and the top services and accounts, from the generated demo data">
</picture>

## Try it

You need Python 3.12 or newer. With [uv](https://docs.astral.sh/uv/), run it on generated
demo data with one command:

```bash
uvx curviz --demo
```

The first run writes a deterministic demo export into the cache folder (13 months, about
370,000 line items, 21 MB), which takes a few seconds. Later runs reuse it. The page opens in
your browser.

To install it as a command instead, use `uv tool install curviz`, `pipx install curviz` or
`pip install curviz`.

## Open your own export

```bash
curviz ./cur-export
```

`<path>` can be a single Parquet file, a folder of Parquet files, a CUR 2.0 export folder, a
legacy CUR Parquet export or a [CURGen](https://github.com/danjellesma/curgen) run. With
manifests, curviz reads only the latest refresh of each billing period. CSV exports are not
supported. [Supported inputs](https://github.com/danjellesma/curviz/blob/main/docs/INPUTS.md)
lists the layouts, the required columns and every error message.

### Open an export in S3

Reading from S3 needs the `s3` extra, which adds the AWS SDK for Python (boto3):

```bash
uvx "curviz[s3]" s3://my-bucket/cur/my-export --profile prod
```

curviz signs in the way the AWS CLI does (environment variables, a profile, SSO or an instance
role) and stores no credentials. It downloads only the files of the latest refresh of each
billing period, summarizes them on your machine and deletes the download. If nothing changed
since the last run, it reuses the saved summary and downloads no billing data. The credentials
need `s3:ListBucket` and `s3:GetObject`. See
[Reading from S3](https://github.com/danjellesma/curviz/blob/main/docs/INPUTS.md#reading-from-s3)
for the details, and for copying an export to disk yourself.

### Options

```text
curviz <path>          open an export: a file, a folder or an s3:// URL
curviz --demo          open generated demo data
  --port PORT          listen on this port (default: any free port)
  --no-open            print the URL without opening a browser
  --no-cache           read the files again instead of using the cached summary
  --profile NAME       AWS profile for an s3:// URL
  --region NAME        AWS region for an s3:// URL
  --version            print the version and exit
```

## What you see

Controls below the tabs set the date range, the cost measure, filters, and whether credits and
Marketplace spend are included. The tabs are:

- **Overview**: headline numbers for the range, a 12-month trend, top services and accounts,
  and the biggest movers.
- **Explorer**: one time series grouped by any dimension or tag key, by day, week or month, as
  stacked bars, lines or stacked areas, with a pivot table below.
- **Breakdown**: a treemap of two dimensions that you can drill into.
- **Trends**: period-over-period movers and a calendar heatmap of daily cost.
- **Tags**: tag coverage, cost by tag value, and untagged spend by service.
- **Resources**: the most expensive resources, with search, change against earlier months and a
  monthly sparkline.
- **Compute**: EC2 instance spend by instance type or purchase option (On-Demand, Reserved,
  Savings Plan, Spot).
- **Discounts**: a waterfall from public on-demand cost to net amortized cost.
- **Commitments**: Savings Plan and reservation utilization, coverage and savings.
- **Reports**: saved combinations of charts and tables, printable, and shareable as JSON. A
  report stores its settings, never your data.
- **Data**: the files read, the S3 URL they came from, the date span, warnings, and which dimensions the export has.

A tab that needs columns your export lacks is hidden, and the Data tab says what is missing.

The screenshots below use the generated demo data from `curviz --demo`.

**Explorer**: weekly cost by service as stacked bars.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/explorer-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/explorer-light.png">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/explorer-light.png" alt="Explorer tab: a year of weekly net amortized cost by service as stacked bars">
</picture>

**Breakdown**: a treemap of service by usage type. Click a tile to drill in.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/breakdown-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/breakdown-light.png">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/breakdown-light.png" alt="Breakdown tab: a treemap of cost by service and usage type">
</picture>

**Trends**: a calendar heatmap of daily cost.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/calendar-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/calendar-light.png">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/calendar-light.png" alt="Trends tab: a calendar heatmap of daily cost over twelve months">
</picture>

**Discounts**: a waterfall from public on-demand cost to net amortized cost.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/waterfall-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/waterfall-light.png">
  <img src="https://raw.githubusercontent.com/danjellesma/curviz/main/assets/screenshots/waterfall-light.png" alt="Discounts tab: a waterfall from public on-demand cost to net amortized cost">
</picture>

Every table can be downloaded as CSV or copied into a spreadsheet, every chart can be saved as
PNG, and any tab can be printed or saved as PDF. The view is kept in the URL, so a bookmark or
a reload brings back the same tab, range and filters.

## Cost measures

Costs are **net amortized** by default. When an export lacks the columns a measure needs,
curviz falls back to unblended cost. The cost picker offers:

- `unblended`: what each line item was charged, on the day it was charged.
- `net`: the unblended cost after discounts (`line_item_net_unblended_cost`).
- `amortized`: spreads reserved instance and Savings Plan fees across the period they cover.
- `net_amortized`: the amortized cost after discounts, using
  [AWS's net amortized formula](https://docs.aws.amazon.com/guidance/latest/cloud-intelligence-dashboards/net-amortized-cost.html).
  It falls back to the amortized columns when an export has no net columns.

## Privacy and security

- The server listens on `127.0.0.1` only, checks the `Host` header, and requires a random
  per-run token on every API request. The page keeps the token in the URL fragment and sends
  it in a request header, so it never appears in a request URL.
- The page runs under `Content-Security-Policy: default-src 'self'`. It loads no fonts, scripts
  or images from anywhere else (its font, Geist, ships with curviz).
- curviz makes no outbound network requests unless you give it an `s3://` URL. Then it only
  lists and downloads that export from S3, plus whatever sign-in your AWS configuration needs.
  It never writes to S3.
- The only files curviz writes are its cache and the exports you ask for. The cache holds a
  daily summary of each export so the next run starts quickly. It lives in
  `$CURVIZ_CACHE_DIR`, else `$XDG_CACHE_HOME/curviz`, else `~/.cache/curviz`, and keeps the
  five most recently used summaries. Files downloaded from S3 are kept there only until they
  are summarized.

To report a vulnerability, see the
[security policy](https://github.com/danjellesma/curviz/blob/main/SECURITY.md).

## Status

This is the first release. Until 1.0, a minor version may change the command line or the cache
format; the [changelog](https://github.com/danjellesma/curviz/blob/main/CHANGELOG.md) lists
every change. curviz is a viewer: it shows what is in your export and leaves the conclusions to
you, so it has no anomaly alerts or recommendations.

## Contributing

Bug reports and pull requests are welcome. See
[CONTRIBUTING.md](https://github.com/danjellesma/curviz/blob/main/CONTRIBUTING.md) for setup and
checks. Never attach a real billing export to an issue or pull request; reproduce problems with
`curviz --demo` instead.

## License

curviz is licensed under the
[Apache License 2.0](https://github.com/danjellesma/curviz/blob/main/LICENSE). If you
redistribute it, keep the [NOTICE](https://github.com/danjellesma/curviz/blob/main/NOTICE) file.
The web interface bundles third-party software listed in
[THIRD_PARTY_LICENSES.txt](https://github.com/danjellesma/curviz/blob/main/THIRD_PARTY_LICENSES.txt).
