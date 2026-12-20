# CUR schema reference

Reference files for the two AWS Cost and Usage Report formats, and notes on how the formats
behave. They exist so curviz's assumptions can be checked without the original sources.

| File | What it is |
|---|---|
| `cur2-columns.csv` | CUR 2.0 (Data Exports) columns and Athena types |
| `legacy-cur-columns.csv` | Legacy CUR columns and Athena types |

## Column files

Both column lists were transcribed from Athena `CREATE EXTERNAL TABLE` statements made by a
Glue crawler. Each describes one configured export, so they show what that export's settings
produced (both, for example, include split cost allocation `split_line_item_*` columns). They
are not a complete list of every column AWS can produce. The legacy table was last changed in
September 2024, so columns AWS added after that are in neither list. Newer CUR 2.0 columns
include `capacity_reservation_*`, `line_item_iam_principal` and `line_item_user_identifier`.
Athena also lowercases column names, so the Parquet files may spell a column differently: the
CURGen fixture writes `product_instanceSKU` where the DDL has `product_instancesku`. A real
CUR 2.0 export used exactly the 125 lowercase names of `cur2-columns.csv`. Its files hold no
billing period column: `BILLING_PERIOD` exists only as the `data/BILLING_PERIOD=YYYY-MM/`
directory name.

Columns in both files:

- `column`, `type`: as the crawler recorded them. `type` uses Athena types: `string`, `double`,
  `timestamp`, `map<…>`.
- `category`: the column-name prefix (`line_item`, `product`, `savings_plan`, …).
- `partition`: `true` for the partition key. That is `billing_period` in CUR 2.0, and `year`
  and `month` in legacy CUR.
- `in_legacy` / `in_cur2`: whether the other format's list has a column of the same name.
- `seen_in_legacy_sample`: whether the column appeared in at least one file of a real legacy
  CUR Parquet export.

Removed from the legacy list: 37 `resource_tags_user_*` columns and one `cost_category_*`
column. Their names are an organization's own tag keys and cost category names. The 10
AWS-generated `resource_tags_aws_*` columns are kept. The real export also had
`resource_tags_aws_created_by`, which is not in the legacy DDL.

### How the formats differ

| | CUR 2.0 | Legacy CUR |
|---|---|---|
| Tags | one `resource_tags` map. In a real export every key was `user_` + the tag key (`user_team`), lowercase, with no `:`; rows without tags have `{}`, never NULL. The demo's bare `team` is not what AWS writes | one flat column per key: `resource_tags_user_team` |
| Cost categories | one `cost_category` map | one flat `cost_category_*` column per category |
| Discounts | `discount` map, plus flat `discount_total_discount` and `discount_bundled_discount` | flat `discount_*` columns (`edp`, `private_rate`, `ri_volume`, `bundled`, `total`) |
| Product attributes | 21 fixed flat `product_*` columns (below), the rest in the `product` map | every attribute is a flat `product_*` column (334 in this DDL) |
| Account names | `bill_payer_account_name`, `line_item_usage_account_name` | none |
| Only in this format | `savings_plan_instance_type_family`, `reservation_availability_zone`, `product_instancesku` | `product_region`, `product_product_name`, `product_servicename` and the other flat attributes |
| Column set | expected to be fixed every month (not observed: no CUR 2.0 data was available) | changes from month to month (see below) |
| Layout | `data/BILLING_PERIOD=YYYY-MM/…`, manifest in `metadata/BILLING_PERIOD=…/` listing `dataFiles` (from curviz's loader, not from these references) | `<prefix>/year=YYYY/month=M/*.parquet`, manifest in `<YYYYMMDD-YYYYMMDD>/<report>-Manifest.json` with `reportKeys` and a typed `columns` list |

The 21 flat `product_*` columns in CUR 2.0 are:

- `product_comment`, `product_fee_code`, `product_fee_description`
- `product_from_location`, `product_from_location_type`, `product_from_region_code`
- `product_instance_family`, `product_instance_type`, `product_instancesku`
- `product_location`, `product_location_type`, `product_operation`, `product_pricing_unit`
- `product_product_family`, `product_region_code`, `product_servicecode`, `product_sku`
- `product_to_location`, `product_to_location_type`, `product_to_region_code`, `product_usagetype`

Anything else, such as the product name or the legacy `region` attribute, is only in the
`product` map in CUR 2.0. In a real export the map keys are the legacy attribute names without
the `product_` prefix, in snake_case: `product_name`, `region`, `instance_type_family`,
`operating_system`, `servicename`, `storage_class`, … A key is present only when the line has
a value, so the map never holds NULL or `''` values, and it is never NULL itself.

Types are the same in both formats:

- Rates are `string`: `*_rate`, `pricing_public_on_demand_rate`. The exception is
  `savings_plan_savings_plan_rate`, which is `double`.
- Commitment start and end times are ISO 8601 `string` values: `reservation_start_time`,
  `savings_plan_end_time` and the like.
- Unit counts are `string`: `reservation_number_of_reservations`, `*_units`.
- Line item and billing period dates are `timestamp`. In Parquet they are UTC-adjusted
  INT64 values, which DuckDB reads as `TIMESTAMP WITH TIME ZONE`.

## What a real CUR 2.0 export showed

Facts about AWS's format, from one real CUR 2.0 (Data Exports) export. That export had no
Reserved Instances or Savings Plans, so the commitment facts in the legacy section below are
still unchecked for CUR 2.0.

- **Blanks are NULL, not `''`.** This is the opposite of legacy CUR. Missing text values in
  `pricing_term`, `line_item_resource_id`, `product_instance_type`, `product_region_code`,
  `pricing_purchase_option` and the other string columns are NULL. The only `''` values were in
  the `reservation_*` unit-count string columns. Code that reads both formats has to treat `''`
  and NULL as the same thing.
- **Maps are never NULL.** `resource_tags`, `cost_category` and `discount` are `{}` when empty.
- **Timestamps have no time zone.** DuckDB reads the line item and billing period dates as
  plain `TIMESTAMP` (UTC wall-clock values), where legacy Parquet gives `TIMESTAMP WITH TIME
  ZONE`.
- **`pricing_term` by line item type:**
  - `Usage`: `OnDemand`, `Spot` (on `SpotUsage` usage types) or NULL.
  - `Fee`: `OnDemand` or NULL. `Credit`: `OnDemand`. `Tax`: NULL.
  - `pricing_purchase_option` was NULL on every line (no reservations in this export).
- **Region codes:** `product_region_code` is NULL on about a third of `Usage` lines. Most of
  those (about 70%) have `product_from_region_code`. `product['region']` is present on some of
  them, including the value `global`.
- **Account names** (`bill_payer_account_name`, `line_item_usage_account_name`) were filled in
  on every line.
- **Marketplace** lines carry `product['product_name']` (the readable name) and only a handful
  of other product-map keys.
- **The same as legacy:** `Fee` and `Tax` lines can have a usage start date after the billing
  period; data transfer lines have `product_servicecode = 'AWSDataTransfer'` with the sending
  service in `line_item_product_code`; `bill_bill_type` values `Anniversary` and `Purchase`.

## What the real legacy export showed

These are facts about AWS's format, not about the account, seen in one real legacy CUR
export. Where the CUR 2.0 section above disagrees (blanks, time zones), the difference is
between the formats.

- **Legacy columns come and go.** A column is written only for months where it has a value.
  `pricing_purchase_option`, `pricing_offering_class`, `pricing_lease_contract_length`,
  `reservation_reservation_a_r_n` and the `savings_plan_*` term and time columns are missing
  from every file in the earlier months. Reading several months with `union_by_name` turns
  them into NULL there.
- **Blank strings are `''`, not NULL.** This holds for missing text values in
  `pricing_term`, `line_item_resource_id`, `product_instance_type`, `product_region_code` and
  the others. Together with the point above, one meaning arrives in two forms, `''` and NULL.
- **`pricing_term` by line item type:**
  - `Usage`: `OnDemand`. It is `''` on free-tier and some request or data-transfer lines.
  - `SavingsPlanCoveredUsage` and `SavingsPlanNegation`: `OnDemand`.
  - `DiscountedUsage`, `RIFee` and `SavingsPlanRecurringFee`: `Reserved`.
  - `Tax`: mostly `''`.
  - The value is spelled `OnDemand`, never `On-Demand`.
- **`pricing_purchase_option`** is filled in only on `pricing_term = 'Reserved'` lines. Its
  values include `No Upfront` and the old `Heavy Utilization`, which is still in current
  data. It is `''` on `SavingsPlanCoveredUsage`.
- **Savings Plan columns:** `savings_plan_offering_type` holds a plan type with no spaces,
  in the form `ComputeSavingsPlans`. `savings_plan_payment_option` uses the same words as
  `pricing_purchase_option` (`No Upfront`, …). `savings_plan_purchase_term` is in the form
  `1yr`.
- **Reservation dates:** `reservation_start_time` and `reservation_end_time` are filled in on
  `RIFee` lines only. They are empty on `DiscountedUsage`.
- **Region codes:**
  - `product_region_code` is empty on about a fifth of `Usage` lines. Most are data transfer.
  - Those lines have `product_from_region_code` and `product_to_region_code`.
  - Legacy CUR also has `product_region` there, including the value `global`.
- **Service codes:** for data transfer, `line_item_product_code` names the service that sent
  the data (`AmazonEC2`, `AmazonRDS`, …), while `product_servicecode` is `AWSDataTransfer`.
- **Line item types seen:** `Usage`, `DiscountedUsage`, `SavingsPlanCoveredUsage`,
  `SavingsPlanNegation`, `SavingsPlanRecurringFee`, `RIFee`, `Fee`, `Tax`, `Credit`,
  `Refund`.
  - `bill_bill_type` values: `Anniversary`, `Purchase`, `Refund`.
  - `DiscountedUsage` has an unblended cost of 0. The reservation's cost is in `RIFee`, and
    `reservation_effective_cost` holds the amortized value.
- **Usage dates outside the billing period:** a few `Fee` and `Tax` lines have a
  `line_item_usage_start_date` after their billing period ends. Monthly totals keyed on usage
  date can therefore differ slightly from the invoice.
- **Marketplace product codes:** Marketplace lines (`bill_billing_entity = 'AWS Marketplace'`)
  use opaque product codes. Only `product_product_name` makes them readable.

## Service, operation and usage type are not a strict tree

It is natural to read billing data as service → operation → usage type, with each usage type
under one operation. The real data does not work that way, so code should not key anything on
that assumption:

- **One usage type, several operations in one service.** EC2 Spot usage
  (`USW2-SpotUsage:m7g.xlarge`) appears under `RunInstances:SV001`, `:SV002` and `:SV004`.
  Inter-region bytes appear under both `RunInstances` and `PublicIP-In`.
- **One usage type, several services.** Nearly all of these are data transfer:
  `DataTransfer-Out-Bytes` appears under many product codes and operations.
- **Operation names recur across services** (`Storage`, `StandardStorage`, `GET`,
  `ListKeys`), so an operation is unique only within its product code.
- **Blank operations.** `Tax`, `Credit` and `Refund` lines often have no operation, even when
  the `Usage` lines for the same usage type do (`Lambda-GB-Second` is under `Invoke` on usage
  lines and blank on tax lines).
