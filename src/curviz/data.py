"""Load an export into DuckDB as daily and monthly summaries, and answer every query from them."""

from __future__ import annotations

import datetime as dt
from contextlib import nullcontext
from dataclasses import replace
from functools import cached_property
from importlib.resources import files
from pathlib import Path

import duckdb

from curviz import cache as cache_files
from curviz import commitments as commit
from curviz import discounts as disc
from curviz.cache import cache_dir, cache_key
from curviz.query import (
    SOURCES,
    TABLES,
    QuerySpec,
    build_ranking_sql,
    build_sql,
    build_total_sql,
    check_key,
    dimension_expression,
    literal,
    region_sources,
    validate_spec,
)
from curviz.s3 import S3Export
from curviz.sources import REQUIRED, LoadError, check_files, discover, short_error

# billing column -> source column. All optional; a missing one is '(none)' (or an
# empty tag map), so the column shapes of `daily` never depend on the export.
OPTIONAL = {
    "account": "line_item_usage_account_id",
    "region": "product_region_code",
    "charge_type": "line_item_line_item_type",
    "tags": "resource_tags",
    # The extra dimensions of plan chunk 1.1.
    "account_name": "line_item_usage_account_name",
    "payer_account": "bill_payer_account_id",
    "usage_type": "line_item_usage_type",
    "operation": "line_item_operation",
    "product_family": "product_product_family",
    "instance_type": "product_instance_type",
    "pricing_term": "pricing_term",
    "billing_entity": "bill_billing_entity",
}

# Summed billing columns -> source column. Not dimensions: `daily` sums them, and they
# are 0 when the source is missing. `public_on_demand_cost` feeds the discounts tab.
SUMMED = {
    "usage_amount": "line_item_usage_amount",
    "public_on_demand_cost": "pricing_public_on_demand_cost",
}

# The columns that bound a line's billing period: its first instant, and the next period's.
PERIOD_COLUMNS = ("bill_billing_period_start_date", "bill_billing_period_end_date")

# The column naming a resource, for the monthly resource table (chunk 5.6).
RESOURCE_COLUMN = "line_item_resource_id"

# Every dimension `daily` can group by, in display order. A group key in a query is one
# of these, or "tag:<key>".
DIMENSIONS = (
    "service",
    "account",
    "region",
    "charge_type",
    "account_name",
    "payer_account",
    "usage_type",
    "operation",
    "product_family",
    "instance_type",
    "purchase_option",
    "pricing_term",
    "billing_entity",
)

DIMENSION_LABELS = {
    "service": "Service",
    "account": "Account",
    "region": "Region",
    "charge_type": "Charge type",
    "account_name": "Account name",
    "payer_account": "Payer account",
    "usage_type": "Usage type",
    "operation": "Operation",
    "product_family": "Product family",
    "instance_type": "Instance type",
    "purchase_option": "Purchase option",
    "pricing_term": "Pricing term",
    "billing_entity": "Billing entity",
}

# The CUR 2.0 amortized cost formula, from the AWS documentation. Each column
# may be missing from an export, in which case it is replaced by 0 (the ARN by '').
AMORTIZED = """case line_item_line_item_type
      when 'SavingsPlanCoveredUsage' then {savings_plan_savings_plan_effective_cost}
      when 'SavingsPlanRecurringFee' then {savings_plan_total_commitment_to_date} - {savings_plan_used_commitment}
      when 'SavingsPlanNegation' then 0
      when 'SavingsPlanUpfrontFee' then 0
      when 'DiscountedUsage' then {reservation_effective_cost}
      when 'RIFee' then {reservation_unused_amortized_upfront_fee_for_billing_period} + {reservation_unused_recurring_fee}
      else case when line_item_line_item_type = 'Fee'
                and coalesce({reservation_reservation_a_r_n}, '') <> '' then 0
                else {line_item_unblended_cost} end
    end"""

AMORTIZED_COLUMNS = (
    "savings_plan_savings_plan_effective_cost",
    "savings_plan_total_commitment_to_date",
    "savings_plan_used_commitment",
    "reservation_effective_cost",
    "reservation_unused_amortized_upfront_fee_for_billing_period",
    "reservation_unused_recurring_fee",
    "reservation_reservation_a_r_n",
    "line_item_unblended_cost",
)

# The net amortized cost formula, from AWS's Cloud Intelligence Dashboards guidance:
# https://docs.aws.amazon.com/guidance/latest/cloud-intelligence-dashboards/net-amortized-cost.html
# It amortizes the net (discounted) RI and Savings Plan fees and falls back to the
# non-net columns when an export omits them. A missing column becomes NULL, so COALESCE
# picks the fallback; the outer COALESCE in the select covers the remaining NULLs.
NET_AMORTIZED = """case
      when line_item_line_item_type = 'SavingsPlanRecurringFee' then
        ({savings_plan_total_commitment_to_date} - {savings_plan_used_commitment})
        * coalesce(coalesce(
            {savings_plan_net_amortized_upfront_commitment_for_billing_period},
            {savings_plan_amortized_upfront_commitment_for_billing_period})
          / nullif({savings_plan_amortized_upfront_commitment_for_billing_period}, 0), 1)
      when line_item_line_item_type = 'RIFee' then coalesce(
        {reservation_net_unused_amortized_upfront_fee_for_billing_period}
        + {reservation_net_unused_recurring_fee},
        {reservation_unused_amortized_upfront_fee_for_billing_period}
        + {reservation_unused_recurring_fee})
      when line_item_line_item_type = 'SavingsPlanCoveredUsage' then coalesce(
        {savings_plan_net_savings_plan_effective_cost},
        {savings_plan_savings_plan_effective_cost})
      when line_item_line_item_type = 'DiscountedUsage' then coalesce(
        {reservation_net_effective_cost}, {reservation_effective_cost})
      when line_item_line_item_type = 'Fee'
        and coalesce({reservation_reservation_a_r_n}, '') = '' then coalesce(
        {line_item_net_unblended_cost}, {line_item_unblended_cost})
      when line_item_line_item_type in ('Usage', 'Tax', 'Credit', 'Refund') then coalesce(
        {line_item_net_unblended_cost}, {line_item_unblended_cost})
      else 0
    end"""

NET_AMORTIZED_COLUMNS = (
    "savings_plan_total_commitment_to_date",
    "savings_plan_used_commitment",
    "savings_plan_net_amortized_upfront_commitment_for_billing_period",
    "savings_plan_amortized_upfront_commitment_for_billing_period",
    "reservation_net_unused_amortized_upfront_fee_for_billing_period",
    "reservation_net_unused_recurring_fee",
    "reservation_unused_amortized_upfront_fee_for_billing_period",
    "reservation_unused_recurring_fee",
    "savings_plan_net_savings_plan_effective_cost",
    "savings_plan_savings_plan_effective_cost",
    "reservation_net_effective_cost",
    "reservation_effective_cost",
    "reservation_reservation_a_r_n",
    "line_item_net_unblended_cost",
    "line_item_unblended_cost",
)

# measure name -> column in `daily`
MEASURE_COLUMNS = {
    "unblended": "cost",
    "net": "cost_net",
    "amortized": "cost_amortized",
    "net_amortized": "cost_net_amortized",
}

# The measure the page shows unless another one is chosen.
DEFAULT_MEASURE = "net_amortized"

# `/api/values`: the page size is always bounded, so one busy dimension cannot produce
# a huge response. Both endpoints share the default so the server and the client agree.
VALUES_LIMIT_DEFAULT = 50
VALUES_LIMIT = (1, 200)


def day_expression(types: dict[str, str]) -> str:
    """The day a line counts on: its usage start date, kept inside its billing period.

    Some Fee and Tax lines start after the period they are billed in. Counting them on the
    period's last day keeps every month equal to its bill. `types` maps column to DuckDB type;
    without usable period columns, or on a line where they are blank, the usage date stands.
    """
    day = "cast(line_item_usage_start_date as date)"
    if any(not types.get(c, "").startswith(("TIMESTAMP", "DATE")) for c in PERIOD_COLUMNS):
        return day
    start, end = PERIOD_COLUMNS
    # greatest and least skip NULLs.
    return f"greatest(least({day}, cast({end} as date) - 1), cast({start} as date))"


def monthly_routable(spec: QuerySpec, data_min: dt.date | None, data_max: dt.date | None) -> bool:
    """Whether the monthly rollup answers `spec` exactly as `daily` would (chunk 8.1).

    Only months can be read from the rollup, so the range must start on the first of a month
    (or at the first day of the data) and end on the last of a month (or at the last day of
    the data), and the periods must be months or absent. `spec` has its dates clipped to the
    data already; an open end counts as the data's end.
    """
    if spec.source != "daily" or spec.granularity not in ("none", "month"):
        return False
    if data_min is None or data_max is None:
        return False
    start = spec.start or data_min
    end = spec.end or data_max
    starts_clean = start.day == 1 or start <= data_min
    ends_clean = (end + dt.timedelta(days=1)).day == 1 or end >= data_max
    return starts_clean and ends_clean


class Dataset:
    """A loaded export. Holds only the daily summary, so queries never reread the files."""

    def __init__(self, path: Path | S3Export, cache: bool = True):
        remote = path if isinstance(path, S3Export) else None
        # The S3 URL the files came from, or None for local files. The Data tab shows it.
        self.source = remote.url if remote else None
        with remote or nullcontext():
            self._open(path, remote, cache)

    def _open(self, path: Path | S3Export, remote: S3Export | None, cache: bool) -> None:
        sources, self.warnings = remote.discover() if remote else discover(path)
        self._db = duckdb.connect()
        self._idle: list[duckdb.DuckDBPyConnection] = []  # cursors no request is using
        self._rankings: dict[tuple, tuple[list[str], int]] = {}
        self.file_count = len(sources)
        self.cached = False
        # Where the summary came from: "hit" (a saved cache), "built" (read the files and
        # saved one) or "miss" (read the files without a cache). The Data tab shows it.
        self.cache_status = "miss"

        summary = None
        if cache:
            try:
                key = remote.cache_key(sources) if remote else cache_key(sources)
                summary = cache_dir() / (key + ".duckdb")
            except OSError:  # a source vanished: load it normally and skip the cache
                summary = None

        saved = cache_files.read(self._db, summary) if summary is not None else None
        if saved is not None:
            self.cached = True
            self.cache_status = "hit"
            self.currency = saved["currency"]
            self.file_count = saved["file_count"]
            self.has = saved["has"]
            self.measures = saved["measures"]
            self.warnings.extend(saved["warnings"])
        else:
            found = len(self.warnings)
            if remote:
                remote.fetch(sources)
            try:
                self._load(sources)
            except duckdb.Error as error:
                raise LoadError(f"could not read the files: {short_error(error)}") from error
            if summary is not None:
                self._save(summary, self.warnings[found:])

        # Everything needed is now in memory. Stop DuckDB from touching files or the network.
        self._db.execute("set enable_external_access = false")
        self._first_day, self._last_day = self._rows("select min(day), max(day) from daily")[0]

    def _save(self, path: Path, warnings: list[str]) -> None:
        """Cache the summary with the `warnings` of loading it. Never fails the load."""
        try:
            cache_files.write(
                self._db,
                path,
                {
                    "currency": self.currency,
                    "file_count": self.file_count,
                    "has": self.has,
                    "measures": self.measures,
                    "warnings": warnings,
                },
            )
            self.cache_status = "built"
        except (OSError, duckdb.Error) as error:
            self.warnings.append(f"Could not write the summary cache: {error}")

    def _load(self, sources: list[str]) -> None:
        db = self._db
        self.warnings.extend(check_files(sources))  # inside, so cached loads repeat its warnings
        db.execute("set timezone = 'UTC'")  # otherwise days shift with the machine's time zone
        db.execute("set preserve_insertion_order = false")  # cheaper than keeping file order
        listing = ", ".join(literal(s) for s in sources)
        db.execute(
            f"create view raw as select * from read_parquet([{listing}], "
            "union_by_name = true, hive_partitioning = false)"
        )
        types = {row[0]: row[1] for row in db.execute("describe raw").fetchall()}
        columns = set(types)
        if not db.execute("select count(*) from raw").fetchone()[0]:
            self.warnings.append("The files hold no line items, so every total is 0.")

        missing = [c for c in REQUIRED if c not in columns]
        if missing:
            raise LoadError(f"not a CUR 2.0 export: missing {', '.join(missing)}")

        if "line_item_currency_code" in columns:
            currency = "coalesce(line_item_currency_code, 'USD')"
        else:
            currency = "'USD'"
            self.warnings.append("No currency column; assuming USD.")

        # A row is marketplace spend when the billing entity names AWS Marketplace, or when
        # its product code is AWS Marketplace itself. The entity column is optional.
        terms = []
        if "bill_billing_entity" in columns:
            terms.append("coalesce(bill_billing_entity, '') ilike '%marketplace%'")
        terms.append("coalesce(line_item_product_code, '') = 'AWSMarketplace'")

        select = [
            f"{day_expression(types)} as day",
            f"{currency} as currency",
            "coalesce(nullif(line_item_product_code, ''), '(none)') as service",
            "(" + " or ".join(terms) + ") as marketplace",
            "line_item_unblended_cost as cost",
        ]
        self.has = set()
        region = region_sources(types)
        for name, source in OPTIONAL.items():
            if name == "region" and region:
                self.has.add(name)
                value = f"coalesce({', '.join(region)}, '(none)')"
            elif source in columns:
                self.has.add(name)
                if name == "tags":
                    value = source
                else:
                    value = f"coalesce(nullif({source}, ''), '(none)')"
            else:
                value = "null::map(varchar, varchar)" if name == "tags" else "'(none)'"
                self.warnings.append(f"No {source} column, so {name.replace('_', ' ')} is hidden.")
            select.append(f"{value} as {name}")

        # `purchase_option` is derived in summary.sql from charge_type and usage_type.
        if "charge_type" in self.has:
            self.has.add("purchase_option")

        # Columns that are summed rather than grouped: 0 when the export lacks them.
        for name, source in SUMMED.items():
            if source in columns:
                self.has.add(name)
                select.append(f"coalesce({source}, 0) as {name}")
            else:
                select.append(f"0 as {name}")

        # Only resources that some line names are listed, so '' marks "no resource".
        resource = f"coalesce({RESOURCE_COLUMN}, '')" if RESOURCE_COLUMN in columns else "''"
        select.append(f"{resource} as resource_id")

        # Extra cost measures, computed once per row in the billing view.
        self.measures = ["unblended"]
        extra: list[str] = []
        # An account without discounts has the net columns too, NULL on every line. A net
        # measure would then read as $0, so it is offered only when some line has a value.
        if "line_item_net_unblended_cost" in columns and db.execute(
            "select count(line_item_net_unblended_cost) > 0 from raw"
        ).fetchone()[0]:
            self.measures.append("net")
            select.append("coalesce(line_item_net_unblended_cost, 0) as cost_net")
            extra.append("cost_net")
        if "line_item_line_item_type" in columns:
            absent = [c for c in AMORTIZED_COLUMNS if c not in columns]
            if absent:
                self.warnings.append(
                    f"No {', '.join(absent)} column{'s' if len(absent) > 1 else ''}, "
                    "so amortized cost counts them as 0."
                )
            values = {c: (c if c in columns else "0") for c in AMORTIZED_COLUMNS}
            if "reservation_reservation_a_r_n" not in columns:
                values["reservation_reservation_a_r_n"] = "''"  # text, so Fee rows keep their cost
            select.append(f"coalesce({AMORTIZED.format(**values)}, 0) as cost_amortized")
            extra.append("cost_amortized")
            self.measures.append("amortized")
            net_values = {c: (c if c in columns else "null") for c in NET_AMORTIZED_COLUMNS}
            select.append(f"coalesce({NET_AMORTIZED.format(**net_values)}, 0) as cost_net_amortized")
            extra.append("cost_net_amortized")
            self.measures.append("net_amortized")
            net_columns = (
                "line_item_net_unblended_cost",
                "reservation_net_effective_cost",
                "savings_plan_net_savings_plan_effective_cost",
                "reservation_net_unused_amortized_upfront_fee_for_billing_period",
                "reservation_net_unused_recurring_fee",
                "savings_plan_net_amortized_upfront_commitment_for_billing_period",
            )
            if not any(c in columns for c in net_columns):
                self.warnings.append(
                    "No net cost columns, so net amortized cost matches amortized cost."
                )

        db.execute(f"create view billing as select {', '.join(select)} from raw")
        summed = "".join(f",\n       sum({name}) as {name}" for name in extra)

        def run_sql(name: str) -> None:
            text = files("curviz").joinpath(f"sql/{name}").read_text(encoding="utf-8")
            db.execute(text.replace("{measures}", summed))

        run_sql("summary.sql")
        run_sql("monthly.sql")
        if RESOURCE_COLUMN in columns:
            run_sql("resources.sql")
            self.has.add("resources")
        else:
            self.warnings.append(
                f"No {RESOURCE_COLUMN} column, so the monthly resource table is hidden."
            )

        # Savings Plan and reservation rows, when the export has the columns of their formulas.
        table = commit.build_table_sql(types)
        if table is None:
            self.warnings.append(
                "No Savings Plan or reservation commitment columns, so the Commitments tab is hidden."
            )
        else:
            db.execute(table)
            if db.execute("select count(*) from commitment_daily").fetchone()[0]:
                self.has.add("commitments")
            else:
                db.execute("drop table commitment_daily")

        found = [row[0] for row in db.execute("select distinct currency from daily").fetchall()]
        if len(found) > 1:
            raise LoadError("the files mix currencies, which cannot be added together")
        self.currency = found[0] if found else "USD"

    def _rows(self, sql: str, params: list | None = None) -> list[tuple]:
        """Run one query on its own cursor, so requests served by other threads do not wait."""
        try:
            cursor = self._idle.pop()
        except IndexError:
            cursor = self._db.cursor()
        try:
            return cursor.execute(sql, params or []).fetchall()
        finally:
            self._idle.append(cursor)

    def tag_keys(self) -> list[str]:
        if "tags" not in self.has:
            return []
        sql = "select distinct unnest(map_keys(tags)) from monthly order by 1"
        return [r[0] for r in self._rows(sql)]

    def meta(self) -> dict:
        return self._meta

    @cached_property
    def _meta(self) -> dict:
        # A dimension is offered when its column is in the files. The count is of distinct
        # values, never the values themselves: high-cardinality lists come from /api/values.
        present = [d for d in DIMENSIONS if d == "service" or d in self.has]
        counted = self._rows(
            "select " + ", ".join(f"count(distinct {d})" for d in present) + " from monthly"
        )[0]
        start, end = self._first_day, self._last_day
        names = {}
        if "account_name" in self.has:
            names = dict(
                self._rows(
                    "select account, max(account_name) from monthly "
                    "where account_name <> '(none)' group by 1 order by 1"
                )
            )
        return {
            "currency": self.currency,
            "files": self.file_count,
            "source": self.source,
            "warnings": self.warnings,
            "tag_keys": self.tag_keys(),
            "measures": self.measures,
            "cached": self.cached,
            "cache_status": self.cache_status,
            "date_min": start.isoformat() if start else None,
            "date_max": end.isoformat() if end else None,
            "account_names": names,
            "dimensions": [
                {"key": d, "label": DIMENSION_LABELS[d], "count": int(n)}
                for d, n in zip(present, counted)
            ],
            "has": sorted(self.has),
            "commitment_kinds": self.commitment_kinds(),
        }

    def commitment_kinds(self) -> list[str]:
        """The commitment kinds with rows in `commitment_daily` (empty when it is absent)."""
        if "commitments" not in self.has:
            return []
        found = {row[0] for row in self._rows("select distinct kind from commitment_daily")}
        return [kind for kind in commit.KINDS if kind in found]

    @property
    def default_measure(self) -> str:
        """Net amortized cost when the files support it; otherwise the base unblended cost."""
        return DEFAULT_MEASURE if DEFAULT_MEASURE in self.measures else "unblended"

    def _measure_column(self, measure: str) -> str:
        """The `daily` column for a measure name, or ValueError if it cannot be shown."""
        column = MEASURE_COLUMNS.get(measure)
        if column is not None and measure in self.measures:
            return column
        if column is not None:
            raise ValueError(f"{measure} cost is not available: the files lack the columns it needs")
        raise ValueError(f"unknown measure {measure!r}; use one of {', '.join(self.measures)}")

    def _ranking(self, spec: QuerySpec, column: str) -> tuple[list[str], int]:
        """The values of the first group key, costliest first, and how many there are.

        A ranking over the whole dataset ignores dates and the selection's filters, so the monthly rollup
        answers it exactly, and it is kept: the same colors and top N are asked for constantly.

        An export can hold a million resources and nothing is colored by one, so for
        `resource_id` only the `top_n` values are listed, and none without a `top_n`.
        """
        limit = None
        if spec.group_by[0] == "resource_id":
            if spec.top_n is None:
                return [], 0
            limit = spec.top_n
        if spec.rank_over != "dataset":
            return self._ranked(spec, column, limit)
        if spec.source == "daily":
            spec = replace(spec, source="monthly")
        key = (
            spec.source,
            spec.group_by[0],
            column,
            spec.include_credits,
            spec.include_marketplace,
            spec.rank_filters,
            limit,
        )
        if key not in self._rankings:
            self._rankings[key] = self._ranked(spec, column, limit)
        return self._rankings[key]

    def _ranked(self, spec: QuerySpec, column: str, limit: int | None) -> tuple[list[str], int]:
        rows = self._rows(*build_ranking_sql(spec, column, limit))
        return [row[0] for row in rows], rows[0][2] if rows else 0

    def query(self, spec: QuerySpec) -> dict:
        """Aggregate `daily` or `resource_monthly` as `spec` describes (plan chunk 1.2)."""
        validate_spec(spec, self.has, self.measures)
        measure = spec.measure or self.default_measure
        column = self._measure_column(measure)
        data_min, data_max = self._first_day, self._last_day

        # Build the SQL over the part of the range the data can cover: a request for
        # 1900-01-01..2999-12-31 must not make DuckDB generate a 400,000-day calendar.
        # A range that misses the data intersects to an empty one, so the query returns
        # no rows instead of failing. The response still echoes the range that was asked
        # for, which is what the UI labels an empty result with.
        effective = spec
        if data_min is not None:
            lower = max(spec.start, data_min) if spec.start else data_min
            upper = min(spec.end, data_max) if spec.end else data_max
            if lower != spec.start or upper != spec.end:
                effective = replace(spec, start=lower, end=upper)

        if monthly_routable(effective, data_min, data_max):
            effective = replace(effective, source="monthly")
        ranking, found = self._ranking(effective, column) if spec.group_by else ([], 0)
        rows = self._rows(*build_sql(effective, column, ranking))
        total_cost, total_items = self._rows(*build_total_sql(effective, column))[0]
        start = spec.start or data_min
        end = spec.end or data_max

        columns = ["period"] if spec.granularity != "none" else []
        columns += list(spec.group_by)
        columns.append("cost")
        if spec.source == "daily":
            columns.append("usage_amount")
        columns.append("line_items")

        result_rows = []
        for row in rows:
            values = list(row)
            if spec.granularity != "none":
                values[0] = values[0].isoformat()  # the period; every other cell is raw
            result_rows.append(values)

        return {
            "measure": measure,
            "currency": self.currency,
            "start": start.isoformat() if start else None,
            "end": end.isoformat() if end else None,
            "granularity": spec.granularity,
            "columns": columns,
            "rows": result_rows,
            "ranking": ranking,
            "total": {"cost": total_cost, "line_items": int(total_items)},
            "folded": max(0, found - spec.top_n) if spec.top_n else 0,
        }

    def values(
        self,
        key: str,
        q: str = "",
        limit: int = VALUES_LIMIT_DEFAULT,
        measure: str | None = None,
        source: str = "daily",
    ) -> dict:
        """Distinct values of one dimension or tag key, ranked by cost (chunk 1.3).

        `source="resources"` reads `resource_monthly` instead (chunk 5.6), so the Resources
        tab can search resource ids; only its own columns are valid keys then.

        `q` is matched as a case-insensitive substring; it is a bound parameter, so
        SQL in it is only ever data. At most `limit` values come back, and `more`
        says whether any matched value was left out.
        """
        if source not in SOURCES:
            raise ValueError("source must be 'daily' or 'resources'")
        check_key(key, self.has, source)
        low, high = VALUES_LIMIT
        if isinstance(limit, bool) or not isinstance(limit, int) or not low <= limit <= high:
            raise ValueError(f"limit must be a whole number from {low} to {high}")
        measure = measure or self.default_measure
        column = self._measure_column(measure)
        expression, expression_params = dimension_expression(key, source)

        # `contains` has no wildcards, so `%` and `_` in `q` match themselves; `lower`
        # on both sides makes the match case-insensitive. The name is selected once,
        # in the CTE, so a tag key's `?` appears exactly once too.
        where = "where contains(lower(name), lower(?))\n" if q else ""
        sql = (
            "with found as (\n"
            f"    select {expression} as name, {column} as amount "
            f"from {TABLES['monthly' if source == 'daily' else source]}\n"
            ")\n"
            "select name as value, sum(amount) as cost from found\n"
            f"{where}"
            "group by 1\n"
            "order by cost desc, value\n"
            "limit ?"
        )
        params = expression_params + ([q] if q else []) + [limit + 1]
        rows = self._rows(sql, params)
        return {
            "key": key,
            "values": [{"value": value, "cost": cost} for value, cost in rows[:limit]],
            "more": len(rows) > limit,
        }

    def discounts(self, spec: QuerySpec) -> dict:
        """The waterfall from public on-demand to net amortized cost, and the per-charge-type
        figures behind it (chunk 6.2). Uses the full selection of `spec` except its measure:
        the waterfall is always on net amortized cost. Formulas: see `curviz.discounts`."""
        validate_spec(spec, self.has, self.measures)
        if "public_on_demand_cost" not in self.has:
            raise ValueError("this export has no pricing_public_on_demand_cost column")
        if "net_amortized" not in self.measures:
            raise ValueError("net amortized cost is not available: the files lack a charge type column")
        rows = [
            {"charge_type": r[0], "on_demand": float(r[1]), "amortized": float(r[2]),
             "net_amortized": float(r[3])}
            for r in self._rows(*disc.charge_type_sql(spec))
        ]
        start, end = self._first_day, self._last_day
        first, last = spec.start or start, spec.end or end
        return {
            "currency": self.currency,
            "start": first.isoformat() if first else None,
            "end": last.isoformat() if last else None,
            **disc.waterfall(rows),
            "by_charge_type": rows,
        }

    def commitments(self, spec: QuerySpec) -> dict:
        """Utilization, coverage and savings of Savings Plans and reservations (chunk 6.1).

        Uses the date range and the service, account and region filters of `spec`; any other
        filter key is listed under `filters_ignored`. `granularity` sets the period of
        `series` (day, week or month; "none" means day). Formulas: see `curviz.commitments`.
        """
        validate_spec(spec, self.has, self.measures)
        if "commitments" not in self.has:
            raise ValueError("this export has no Savings Plan or reservation columns")
        start = spec.start or self._first_day
        end = spec.end or self._last_day
        return {
            "currency": self.currency,
            "start": start.isoformat() if start else None,
            "end": end.isoformat() if end else None,
            **commit.report(self._rows, spec, self.commitment_kinds(), self.has),
        }
