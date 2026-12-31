# Supported inputs

This page lists the files and folder layouts that `curviz <path>` accepts, and the messages
it prints when it cannot use them. `<path>` is on your machine or an `s3://` URL.

## Formats

| Input | Supported | Notes |
| --- | --- | --- |
| CUR 2.0 Parquet (AWS Data Exports) | Yes | The format curviz is built for. |
| Any Parquet compression codec | Yes | snappy (what AWS writes), gzip, zstd, lz4, brotli and uncompressed all load. DuckDB reads the codec from each file, so files with different codecs can be mixed. |
| Legacy CUR Parquet | Partly | Costs and the other dimensions load. Tags are hidden, because legacy CUR keeps them in separate `resource_tags_*` columns, which curviz does not read. A warning says so. |
| CSV or CSV.gz exports | No | curviz stops with a message that asks for Parquet. |
| Legacy CUR CSV headers in Parquet (`lineItem/UsageStartDate`) | No | Some converters keep these column names. curviz stops with a message. |
| `s3://` URLs | Yes | Needs the `s3` extra. See [Reading from S3](#reading-from-s3). |
| Other remote URLs (`gs://`, `https://`, …) | No | curviz stops with a message that asks you to download the files. |

## What `<path>` can be

curviz finds every `*.parquet` file under `<path>`, then narrows the list as described below.
Any folder named exactly `focus` is skipped, wherever it is.

### A single Parquet file

```text
cur-2026-10.parquet
```

No layout checks run. A single `.csv`, `.csv.gz` or `.csv.zip` file gets the CSV message; any
other file that is not Parquet fails with "is not readable Parquet".

### A flat folder

```text
my-export/
├── part-00001.snappy.parquet
└── part-00002.snappy.parquet
```

Every Parquet file in the folder is read (unless there are manifests, see below).

### A folder of folders

```text
my-export/
├── 2026-09/
│   └── part-00001.snappy.parquet
└── 2026-10/
    ├── part-00001.snappy.parquet
    └── extra/
        └── part-00002.snappy.parquet
```

The folder is searched recursively, and every `*.parquet` file in it is read. The exception is
a folder that holds `*Manifest.json` files under `metadata/BILLING_PERIOD=…/`: then only the
files those manifests list are read, as described in the next section.

### An AWS CUR 2.0 export with manifests

This is the layout AWS Data Exports writes to S3. Point curviz at the export folder (the one
that holds `data/` and `metadata/`) or at any folder above it that holds only that export.
Manifest entries are resolved against the folder that holds the manifest's `metadata/`.

- Pointing at `data/` itself works, but the manifests in `metadata/` are then out of reach, so
  the version rule in the next section decides which files are read.
- A single `BILLING_PERIOD=…` folder works, but reads only that month, without the manifest
  (the version rule in the next section still applies).

```text
my-export/
├── data/
│   ├── BILLING_PERIOD=2026-09/
│   │   └── my-export-00001.snappy.parquet
│   └── BILLING_PERIOD=2026-10/
│       ├── my-export-00001.snappy.parquet
│       └── my-export-00002.snappy.parquet
└── metadata/
    ├── BILLING_PERIOD=2026-09/
    │   └── my-export-Manifest.json
    └── BILLING_PERIOD=2026-10/
        └── my-export-Manifest.json
```

When there are manifests (`*Manifest.json` files under `metadata/BILLING_PERIOD=…/`), curviz
takes the newest manifest for each billing period and reads only the data files it lists.
Files that no manifest lists are skipped, and a warning gives their number. This keeps an
export that AWS refreshed during the month from being counted twice.

If the manifests exist for only some billing periods, the data of the other periods is skipped
too, so copy `metadata/` in full along with `data/`.

If a manifest lists a file that is not in the folder, curviz stops rather than show incomplete
totals.

### An export that keeps report versions

An export set to keep every version writes one folder per refresh inside each billing period:

```text
my-export/
├── data/
│   └── BILLING_PERIOD=2026-10/
│       ├── 20261002T000000Z-1a2b3c/
│       │   └── my-export-00001.snappy.parquet
│       └── 20261009T000000Z-4d5e6f/
│           └── my-export-00001.snappy.parquet
└── metadata/
    └── BILLING_PERIOD=2026-10/
        ├── 20261002T000000Z-1a2b3c/
        │   └── my-export-Manifest.json
        └── 20261009T000000Z-4d5e6f/
            └── my-export-Manifest.json
```

- With manifests, curviz reads the files listed in the manifest of the newest version folder
  for each billing period.
- Without manifests, curviz reads only the newest version folder of each billing period and
  warns how many files it skipped. Parquet files placed directly in a `BILLING_PERIOD=…`
  folder, outside any version folder, are always read.

"Newest" means the version folder name that sorts last, which for these timestamped names is
the latest refresh.

### A legacy CUR export

```text
my-legacy-report/
└── year=2026/
    ├── month=9/
    │   └── my-legacy-report-00001.snappy.parquet
    └── month=10/
        └── my-legacy-report-00001.snappy.parquet
```

Point curviz at the folder that holds the `year=…` folders, or at one `year=…` folder to read
just that year. Every Parquet file under it is read. Legacy manifests are not used, so nothing is skipped. Tags are
hidden, as described under [Formats](#formats).

### A CURGen run directory

A [CURGen](https://github.com/danjellesma/curgen) run directory has a `cur2/` folder with a CUR
2.0 export inside, and may also hold FOCUS files:

```text
run-2026-10/
├── cur2/
│   ├── data/
│   │   └── BILLING_PERIOD=2026-10/
│   │       └── curgen-cur2-00001.zstd.parquet
│   └── metadata/
│       └── BILLING_PERIOD=2026-10/
│           └── curgen-cur2-Manifest.json
└── focus/
    └── ...
```

When `<path>` has a `cur2/` folder directly inside it, curviz reads only `cur2/`, using the
rules above. A folder above one run works too; a folder above two runs is rejected (below).
`tests/fixtures/solo` is an example.

### What is rejected

A folder that holds two or more exports is rejected, because their totals would be added up.
curviz counts a folder as an export when it contains `BILLING_PERIOD=…` or `year=…` folders,
so this is rejected:

```text
all-exports/
├── export-a/
│   └── data/BILLING_PERIOD=2026-10/export-a-00001.snappy.parquet
└── export-b/
    └── data/BILLING_PERIOD=2026-10/export-b-00001.snappy.parquet
```

The same applies to a folder that holds two or more CURGen runs, or two legacy CUR reports.
Point curviz at one export instead (`all-exports/export-a`).

## Reading from S3

`<path>` can be an `s3://` URL. This needs the `s3` extra, which adds boto3:

```bash
uvx "curviz[s3]" s3://my-bucket/cur/my-export
# or install it: uv tool install "curviz[s3]", pipx install "curviz[s3]", pip install "curviz[s3]"
curviz s3://my-bucket/cur/my-export --profile prod --region eu-west-1
```

The URL can name anything `<path>` can: an export folder (the one that holds `data/` and
`metadata/`), a folder of Parquet files, or a single Parquet file. An access point alias or ARN
can take the place of the bucket name. The layouts and rules above apply unchanged, including the
one that picks the newest manifest of each billing period.

**Credentials.** boto3 looks for them where the AWS CLI does: environment variables, the shared
config and credentials files, `aws login`, SSO, and container or instance roles. `--profile` and
`--region` override the defaults. Run `aws sso login` first if your profile uses SSO. curviz stores
no credentials. They need two permissions, plus `kms:Decrypt` on the key if the bucket uses SSE-KMS
with your own key:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::my-bucket" },
    { "Effect": "Allow", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::my-bucket/cur/my-export/*" }
  ]
}
```

**What is downloaded.** curviz lists the folder, reads the newest manifests, and downloads the
data files they name to a temporary folder inside the cache folder. The files are deleted once
they are summarized, so the disk needs room for one copy of them while curviz loads. Set
`CURVIZ_CACHE_DIR` to use another disk. AWS charges for the requests and the data transferred.

**The cache.** The summary is saved under the bucket, key, size and ETag of each data file. If
none of them changed, the next run lists the folder and reads the manifests, but downloads no
data files. If any of them changed, or with `--no-cache`, it downloads all of them again.

### Copying an export to disk

To keep a local copy, or to open an export repeatedly while it changes, sync it with the AWS CLI,
which downloads only what is new. Keep the Parquet files and the manifests:

```bash
aws s3 sync s3://my-bucket/cur/my-export ./cur-export \
    --exclude '*' --include '*.parquet' --include '*Manifest.json'
curviz ./cur-export
```

Syncing the manifests matters: without them, curviz cannot tell which files belong to the latest
refresh of each billing period.

## Required columns and types

Every file must have these three columns:

| Column | Type |
| --- | --- |
| `line_item_usage_start_date` | date/time |
| `line_item_unblended_cost` | number |
| `line_item_product_code` | text |

Text dates or text costs are rejected. They usually mean a CSV was converted to Parquet without
column types.

All other columns are optional. A missing optional column is never an error; it hides only
what depends on it. Most give a warning (for example "No product_region_code column, so region
is hidden."). Three are silent: a missing `line_item_usage_amount` or
`pricing_public_on_demand_cost` counts as 0, and a missing or empty `line_item_net_unblended_cost`
drops the net measure. The Data tab in the web page shows what is available.

| Column | Unlocks |
| --- | --- |
| `line_item_usage_account_id` | Account dimension |
| `line_item_usage_account_name` | Account name dimension |
| `bill_payer_account_id` | Payer account dimension |
| `product_region_code` | Region dimension. Where it is blank or missing, curviz uses the product's `region` attribute (`product['region']`, or `product_region` in legacy CUR), then `product_from_region_code`, then `product_to_region_code`. The value can be `global` |
| `line_item_line_item_type` | Charge type and purchase option dimensions; the amortized and net amortized measures |
| `line_item_usage_type` | Usage type dimension |
| `line_item_operation` | Operation dimension |
| `product_product_family` | Product family dimension |
| `product_instance_type` | Instance type dimension |
| `pricing_term` | Pricing term dimension |
| `bill_billing_entity` | Billing entity dimension; also marks AWS Marketplace spend |
| `bill_billing_period_start_date`, `bill_billing_period_end_date` | Lines dated outside their billing period count on its first or last day, so a month matches its bill |
| `resource_tags` | Tag keys and the Tags tab |
| `line_item_usage_amount` | Usage amount (0 when missing) |
| `pricing_public_on_demand_cost` | The Discounts tab, and savings on the Commitments tab |
| `line_item_net_unblended_cost` | The net measure, when at least one line has a value; net amortized uses it too |
| `line_item_resource_id` | The Resources tab |
| `line_item_currency_code` | The currency; when missing, curviz assumes USD |
| Savings Plan and reservation columns | The Commitments tab, and exact amortized costs |

The amortized measure uses the Savings Plan and reservation columns of AWS's formula when they
are present and counts a missing one as 0, with a warning. Net amortized falls back to the
non-net columns when the net ones are missing.

## Error messages

Errors print as `curviz: <message>` and exit with status 1. Warnings print as
`warning: <message>` and the load continues. Paths and file names below are examples.

| Situation | Message |
| --- | --- |
| Remote URL other than `s3://` | `https://example.com/cur.parquet is a remote location; curviz reads local files and s3:// URLs only. Download it first.` |
| `s3://` URL without the `s3` extra | `reading from S3 needs the s3 extra, which is not installed. Run uvx "curviz[s3]" s3://…, or install it with: pip install "curviz[s3]"` |
| No AWS credentials | `could not read s3://my-bucket/cur/my-export: no AWS credentials found. Sign in with the AWS CLI, or name a profile with --profile` |
| AWS refuses a request | `could not read s3://my-bucket/cur/my-export: An error occurred (AccessDenied) when calling the ListObjectsV2 operation: Access Denied` |
| Nothing under the S3 URL | `nothing found at s3://my-bucket/cur/my-exprot; check the bucket and path` |
| AWS refreshed the export while curviz read it | `could not read s3://my-bucket/cur/my-export: the export was refreshed during the download. Run curviz again` |
| Not enough disk space for the download | `the export is 41.3 GB, but only 12.0 GB is free in /home/me/.cache/curviz; set CURVIZ_CACHE_DIR to a folder on a larger disk` |
| Path does not exist | `/home/me/cur-exprot does not exist` |
| A single CSV file | `cur-00001.csv.gz is a CSV file; curviz reads Parquet only. Set the export's file format to Parquet (Data Exports: "Parquet"; legacy CUR: "Parquet" compression), or convert the files first` |
| Folder with CSV files and no Parquet | `/home/me/cur-export holds 3 CSV files (such as cur-00001.csv.gz); curviz reads Parquet only. Set the export's file format to Parquet (Data Exports: "Parquet"; legacy CUR: "Parquet" compression), or convert the files first` |
| Folder with no Parquet files | `no Parquet files under /home/me/cur-export` |
| Corrupt or empty Parquet file | `f-00002.parquet is not readable Parquet: it is empty or cut short, which usually means an incomplete download` |
| Several corrupt files | `3 files are not readable Parquet, such as f-00002.parquet: it is empty or cut short, which usually means an incomplete download` |
| A non-CUR Parquet file mixed in | `1 of 13 files are not CUR data, such as notes.parquet, which has no line_item_usage_start_date, line_item_unblended_cost, line_item_product_code columns; remove them or point curviz at the export folder alone` |
| No file is CUR data | `not a CUR 2.0 export: the files have no line_item_usage_start_date, line_item_unblended_cost, line_item_product_code columns` |
| Required column has the wrong type | `line_item_unblended_cost must be number, but f.parquet stores it as VARCHAR` |
| Same column, different types across files | `the files disagree on the type of line_item_usage_type: number in b.parquet; text in a.parquet. They probably come from different exports; point curviz at one export` |
| Legacy CUR CSV headers | `f.parquet has legacy CUR CSV column names such as lineItem/UsageStartDate; curviz reads CUR 2.0 Parquet, whose columns are named like line_item_usage_start_date` |
| Several exports in one folder | `/home/me/all-exports holds 2 exports (export-a, export-b); point curviz at one of them so totals are not added up` |
| Several CURGen runs in one folder | `/home/me/runs holds 2 CURGen runs; pick one so totals are not added up` |
| Manifest names files that are missing | `the manifest names 2 file(s) that are not in this folder, such as my-export-00002.snappy.parquet, so the totals would be incomplete` |
| Manifest cannot be read | `could not read the manifest my-export-Manifest.json: Expecting value: line 1 column 1 (char 0)` |
| Manifest lists no data files | `the manifest under /home/me/cur-export names no data files` |
| Mixed currencies | `the files mix currencies, which cannot be added together` |
| No line items (warning) | `The files hold no line items, so every total is 0.` |
| Legacy CUR tags (warning) | `This looks like a legacy CUR export: tags are in separate resource_tags_* columns (resource_tags_user_owner, resource_tags_user_project and 1 more), which curviz does not read, so tags are hidden. Costs and the other dimensions load as usual.` |
| Missing optional column (warning) | `No line_item_usage_account_id column, so account is hidden.` |
| No currency column (warning) | `No currency column; assuming USD.` |
| Files skipped by the manifest (warning) | `Read the files listed in the newest report manifest, so 4 other files were skipped.` |
| A billing period has data but no manifest (warning) | `No manifest for BILLING_PERIOD=2026-11, so that month was skipped. Copy the export's metadata/ folder in full to read every month.` |
| Older report versions skipped (warning) | `No report manifest, so 4 files from older report versions were skipped.` |

In messages about individual files, the file name is shown relative to the folder the files
have in common, so it may include part of the path, such as
`BILLING_PERIOD=2026-10/f-00002.parquet`.
