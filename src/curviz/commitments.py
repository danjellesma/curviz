"""Savings Plan and reservation summary: the `commitment_daily` table and its queries (chunk 6.1).

Sources (read on 2026-12; re-check them before changing a formula):

* CUR 2.0 data dictionary, Savings Plan columns:
  https://docs.aws.amazon.com/cur/latest/userguide/table-dictionary-cur2-savings-plan.html
* CUR 2.0 data dictionary, Reservation columns:
  https://docs.aws.amazon.com/cur/latest/userguide/table-dictionary-cur2-reservation.html
* How Savings Plan line items behave (hourly or daily recurring fee, covered usage,
  negation, upfront fee): https://docs.aws.amazon.com/cur/latest/userguide/cur-sp.html
* How reservation line items behave (RIFee is monthly, DiscountedUsage is usage):
  https://docs.aws.amazon.com/cur/latest/userguide/regular-reserved-instances.html
* The AWS Cloud Intelligence Dashboards (CUDOS) amortized formulas, which this module
  matches: https://docs.aws.amazon.com/guidance/latest/cloud-intelligence-dashboards/net-amortized-cost.html

The model, per commitment kind:

    used       = effective cost of the usage the commitment covered
    unused     = commitment cost that no usage absorbed
    commitment = used + unused            (what the commitment cost for the period)

    Savings Plan  used   = savings_plan_savings_plan_effective_cost on SavingsPlanCoveredUsage
                  unused = savings_plan_total_commitment_to_date - savings_plan_used_commitment
                           on SavingsPlanRecurringFee (never below 0)
    Reservation   used   = reservation_effective_cost on DiscountedUsage
                  unused = reservation_unused_amortized_upfront_fee_for_billing_period
                           + reservation_unused_recurring_fee on RIFee

Both unused definitions are the ones `data.AMORTIZED` already uses for amortized cost, so
`sum(effective_cost + unused_cost)` here equals the amortized cost of the same lines.
`savings_plan_total_commitment_to_date` is not summed on its own: AWS documents it as the
commitment "for that hour", and using used + unused keeps utilization inside 0..1 even
when a covered line's effective cost and the fee line's used commitment differ by rounding.

SavingsPlanNegation offsets the on-demand cost shown on the covered line, and
SavingsPlanUpfrontFee is the one-time payment that `effective_cost` already amortizes, so
neither is a commitment row.

Dates. A fee or usage line that spans several days is spread evenly over the days it touches
(a monthly RIFee starts on the first of the billing period and ends either at 23:59:59 on its
last day or at midnight on the first of the next, which are the same days), so a date range
that cuts a month takes its share of the fee. A line of one day or less, which is every
hourly or daily Savings Plan line, stays on its usage start date.
"""

from __future__ import annotations

from collections.abc import Callable

from curviz.query import (
    Filter,
    QuerySpec,
    date_clauses,
    filter_clauses,
    period_expression,
    region_sources,
)

KINDS = ("savings_plan", "reservation")

# The line item types that carry the usage a commitment covered, per kind. They are also
# how coverage learns which services and product families a commitment can cover.
COVERED_TYPES = {"savings_plan": "SavingsPlanCoveredUsage", "reservation": "DiscountedUsage"}
FEE_TYPES = {"savings_plan": "SavingsPlanRecurringFee", "reservation": "RIFee"}

SP_REQUIRED = (
    "savings_plan_savings_plan_a_r_n",
    "savings_plan_savings_plan_effective_cost",
    "savings_plan_total_commitment_to_date",
    "savings_plan_used_commitment",
)
RI_REQUIRED = (
    "reservation_reservation_a_r_n",
    "reservation_effective_cost",
    "reservation_unused_amortized_upfront_fee_for_billing_period",
    "reservation_unused_recurring_fee",
)

# The global filters this table can honour; every other filter key is reported back as
# ignored by `Dataset.commitments` instead of silently changing the numbers.
FILTER_KEYS = ("service", "account", "region")

# A line spread over more days than this is treated as having a broken end date.
MAX_SPREAD_DAYS = 366

# `/api/commitments` lists at most this many ARNs, largest commitment first.
ROWS_MAX = 500

TABLE_COLUMNS = (
    "day", "kind", "arn", "account", "service", "region", "instance_family", "term",
    "offering", "is_fee", "covered_on_demand_cost", "effective_cost", "net_effective_cost",
    "unused_cost", "commitment",
)


def _text(columns: set[str], *names: str) -> str:
    """The first non-empty of the named text columns that exist, else ''."""
    parts = [f"nullif({n}, '')" for n in names if n in columns]
    return "coalesce(" + ", ".join(parts + ["''"]) + ")"


def _number(columns: set[str], name: str) -> str:
    return f"coalesce({name}, 0)" if name in columns else "0"


def _lines_sql(kind: str, types: dict[str, str]) -> str:
    """The rows of one kind, one per source line, before spreading over days."""
    columns = set(types)
    regions = region_sources(types)  # the same order as the region dimension of `daily`
    covered, fee = COVERED_TYPES[kind], FEE_TYPES[kind]
    od = _number(columns, "pricing_public_on_demand_cost")
    if kind == "savings_plan":
        arn = "savings_plan_savings_plan_a_r_n"
        effective = "savings_plan_savings_plan_effective_cost"
        net = "savings_plan_net_savings_plan_effective_cost"
        unused = (
            "greatest(coalesce(savings_plan_total_commitment_to_date, 0)"
            " - coalesce(savings_plan_used_commitment, 0), 0)"
        )
        regions.append(_text(columns, "savings_plan_region"))
        family = _text(columns, "savings_plan_instance_type_family")
        term = _text(columns, "savings_plan_purchase_term")
        offering = _text(columns, "savings_plan_offering_type")
    else:
        arn = "reservation_reservation_a_r_n"
        effective = "reservation_effective_cost"
        net = "reservation_net_effective_cost"
        unused = (
            "greatest(coalesce(reservation_unused_amortized_upfront_fee_for_billing_period, 0)"
            " + coalesce(reservation_unused_recurring_fee, 0), 0)"
        )
        family = _text(columns, "product_instance_family")
        # The lease length when the export has it, else the whole years between the
        # reservation's start and end time (a 1 or 3 year term; anything else is blank).
        derived = "''"
        if {"reservation_start_time", "reservation_end_time"} <= columns:
            derived = (
                "case round(date_diff('day', try_cast(reservation_start_time as timestamptz), "
                "try_cast(reservation_end_time as timestamptz)) / 365.25) "
                "when 1 then '1yr' when 3 then '3yr' else '' end"
            )
        term = (
            f"coalesce(nullif({_text(columns, 'pricing_lease_contract_length')}, ''), {derived})"
        )
        offering = _text(columns, "pricing_offering_class")

    effective_value = f"coalesce({effective}, 0)"
    net_value = f"coalesce({net}, {effective}, 0)" if net in columns else effective_value
    account = "coalesce(nullif(line_item_usage_account_id, ''), '(none)')" if (
        "line_item_usage_account_id" in columns
    ) else "'(none)'"
    service = "coalesce(nullif(line_item_product_code, ''), '(none)')"
    region = "coalesce(" + ", ".join(f"nullif({r}, '')" for r in regions + ["''"]) + ", '(none)')"
    if "line_item_usage_end_date" in columns:
        days = (
            # The end is exclusive, so the last day is the one just before it.
            "greatest(1, least(" + str(MAX_SPREAD_DAYS) + ", 1 + date_diff('day', "
            "cast(line_item_usage_start_date as date), "
            "cast(line_item_usage_end_date - interval 1 microsecond as date))))"
        )
    else:
        days = "1"
    return (
        f"select '{kind}' as kind,\n"
        f"       coalesce(nullif({arn}, ''), '(none)') as arn,\n"
        f"       {account} as account, {service} as service, {region} as region,\n"
        f"       {family} as instance_family, {term} as term, {offering} as offering,\n"
        f"       line_item_line_item_type = '{fee}' as is_fee,\n"
        f"       case when line_item_line_item_type = '{covered}' then {od} else 0 end"
        " as covered_on_demand_cost,\n"
        f"       case when line_item_line_item_type = '{covered}' then {effective_value}"
        " else 0 end as effective_cost,\n"
        f"       case when line_item_line_item_type = '{covered}' then {net_value}"
        " else 0 end as net_effective_cost,\n"
        f"       case when line_item_line_item_type = '{fee}' then {unused} else 0 end"
        " as unused_cost,\n"
        f"       cast(line_item_usage_start_date as date) as first_day, {days} as days\n"
        f"from raw\n"
        f"where line_item_line_item_type in ('{covered}', '{fee}')"
    )


def available_kinds(columns: set[str]) -> list[str]:
    """The kinds whose columns this export carries. A kind missing any column of its
    formula is left out whole: a missing unused-cost column would read as 100% utilization."""
    if "line_item_line_item_type" not in columns:
        return []
    kinds = []
    if set(SP_REQUIRED) <= columns:
        kinds.append("savings_plan")
    if set(RI_REQUIRED) <= columns:
        kinds.append("reservation")
    return kinds


def build_table_sql(types: dict[str, str]) -> str | None:
    """`create table commitment_daily ...` over the `raw` view, or None with no kind.

    `types` maps the export's columns to their DuckDB types.
    """
    kinds = available_kinds(set(types))
    if not kinds:
        return None
    union = "\n      union all\n".join(_lines_sql(kind, types) for kind in kinds)
    return (
        "create table commitment_daily as\n"
        "select cast(first_day + t.k::integer as date) as day,\n"
        "       kind, arn, account, service, region, instance_family, term, offering, is_fee,\n"
        "       sum(covered_on_demand_cost / days) as covered_on_demand_cost,\n"
        "       sum(effective_cost / days) as effective_cost,\n"
        "       sum(net_effective_cost / days) as net_effective_cost,\n"
        "       sum(unused_cost / days) as unused_cost,\n"
        "       sum((effective_cost + unused_cost) / days) as commitment\n"
        f"from (\n      {union}\n) as lines, range(0, lines.days) as t(k)\n"
        "group by all"
    )


def utilization(effective: float, commitment: float) -> float | None:
    """used / commitment, or None when there was no commitment to use."""
    return effective / commitment if commitment > 0 else None


def savings(covered_on_demand: float, effective: float, unused: float) -> dict:
    """`gross` = on-demand equivalent - effective cost of the covered usage;
    `net` = gross - the unused commitment, i.e. against everything the commitment cost."""
    gross = covered_on_demand - effective
    return {"savings": gross, "net_savings": gross - unused}


def coverage(covered_on_demand: float, eligible_on_demand: float) -> float | None:
    """covered / (covered + eligible uncovered on-demand), or None when both are 0."""
    total = covered_on_demand + eligible_on_demand
    return covered_on_demand / total if total > 0 else None


def split_filters(filters: tuple[Filter, ...]) -> tuple[tuple[Filter, ...], list[str]]:
    """The filters on service/account/region, and the keys of the rest (ignored)."""
    kept = tuple(f for f in filters if f.key in FILTER_KEYS)
    ignored = sorted({f.key for f in filters if f.key not in FILTER_KEYS})
    return kept, ignored


def _selection(spec, table_has_fee: bool) -> tuple[list[str], list]:
    """Date and filter clauses for `commitment_daily` (fee rows skip the service filter) or
    for `daily`. Params follow the textual order of the clauses."""
    clauses, params = date_clauses("daily", spec.start, spec.end)
    kept, _ = split_filters(spec.filters)
    for key in FILTER_KEYS:
        texts, values = filter_clauses(tuple(f for f in kept if f.key == key), "daily")
        for text in texts:
            # An unused-commitment fee line carries the commitment's product code, not the
            # service of the usage it could not absorb, so a service filter cannot apply.
            clauses.append(f"(is_fee or {text})" if table_has_fee and key == "service" else text)
        params.extend(values)
    return clauses, params


def _where(clauses: list[str]) -> str:
    return " and ".join(clauses) if clauses else "true"


SUMS = (
    "coalesce(sum(covered_on_demand_cost), 0), coalesce(sum(effective_cost), 0), "
    "coalesce(sum(net_effective_cost), 0), coalesce(sum(unused_cost), 0), "
    "coalesce(sum(commitment), 0)"
)


def kind_totals_sql(spec) -> tuple[str, list]:
    clauses, params = _selection(spec, True)
    return f"select kind, {SUMS} from commitment_daily where {_where(clauses)} group by kind", params


def series_sql(spec) -> tuple[str, list]:
    clauses, params = _selection(spec, True)
    granularity = spec.granularity if spec.granularity in ("day", "week", "month") else "day"
    period = period_expression("daily", granularity)
    sql = (
        f"select {period} as period, kind, {SUMS} from commitment_daily "
        f"where {_where(clauses)} group by 1, 2 order by 1, 2"
    )
    return sql, params


def arn_sql(spec, limit: int) -> tuple[str, list]:
    clauses, params = _selection(spec, True)
    sql = (
        "select arn, kind, coalesce(max(nullif(term, '')), ''), "
        f"coalesce(max(nullif(offering, '')), ''), {SUMS} from commitment_daily "
        f"where {_where(clauses)} group by arn, kind order by sum(commitment) desc, arn, kind "
        "limit ?"
    )
    return sql, params + [limit]


def covered_by_service_sql(spec) -> tuple[str, list]:
    """Covered on-demand cost per service and kind, from covered-usage rows only (a fee
    line's service is the commitment's product code, not a service that was covered)."""
    clauses, params = _selection(spec, True)
    clauses.append("not is_fee")
    sql = (
        "select service, kind, coalesce(sum(covered_on_demand_cost), 0) from commitment_daily "
        f"where {_where(clauses)} group by service, kind"
    )
    return sql, params


def eligible_sql(spec, kinds: list[str], on_demand_column: str) -> tuple[str, list]:
    """Uncovered on-demand cost per service, for each kind and for all of them, in one scan.

    Eligibility rule: a `Usage` line with pricing term `OnDemand` whose (service, product
    family) pair appears on at least one covered line (SavingsPlanCoveredUsage for a Savings
    Plan, DiscountedUsage for a reservation) anywhere in the export, whatever the date range
    or filters (read from the monthly rollup, which has the same pairs). Data transfer or
    storage in the same service has another product family, so it is not counted as
    coverable; a service no commitment has ever covered is not counted either.
    `on_demand_column` is `public_on_demand_cost` when the export has it, else `cost`.

    Rows are `(label, service, cost)`: `label` is a kind, or `all` for the pairs any kind
    covers (counted once).
    """
    clauses, params = _selection(spec, False)
    types = [COVERED_TYPES[k] for k in kinds]
    marks = ", ".join("?" for _ in types)
    labels = " ".join(f"when '{COVERED_TYPES[k]}' then '{k}'" for k in kinds)
    sql = (
        "with pairs as (\n"
        "    select service, product_family, charge_type from monthly\n"
        f"    where charge_type in ({marks}) group by all\n"
        "),\n"
        "usage as (\n"
        f"    select service, product_family, coalesce(sum({on_demand_column}), 0) as cost "
        "from daily\n"
        f"    where charge_type = 'Usage' and pricing_term = 'OnDemand' and {_where(clauses)}\n"
        "    group by service, product_family\n"
        ")\n"
        "select 'all' as label, u.service, sum(u.cost)\n"
        "from usage u join (select distinct service, product_family from pairs) p\n"
        "  using (service, product_family) group by u.service\n"
        "union all\n"
        f"select case p.charge_type {labels} end as label, u.service, sum(u.cost)\n"
        "from usage u join pairs p using (service, product_family) group by 1, u.service"
    )
    return sql, types + params


def report(
    rows: Callable[[str, list], list[tuple]], spec: QuerySpec, kinds: list[str], has: set[str]
) -> dict:
    """The `/api/commitments` answer for `spec`, apart from its currency and dates.

    `rows` runs a query; `kinds` are the commitment kinds with rows and `has` the capabilities
    of the export.
    """
    _, ignored = split_filters(spec.filters)
    has_od = "public_on_demand_cost" in has
    coverage_ok = {"charge_type", "pricing_term"} <= has
    od_column = "public_on_demand_cost" if has_od else "cost"

    def bucket(row: tuple) -> dict:
        covered, effective, net, unused, total = (float(x) for x in row)
        out = {
            "covered_on_demand_cost": covered,
            "effective_cost": effective,
            "net_effective_cost": net,
            "unused_cost": unused,
            "commitment": total,
            "utilization": utilization(effective, total),
            "savings": None,
            "net_savings": None,
        }
        if has_od:
            out.update(savings(covered, effective, unused))
        return out

    totals = {row[0]: row[1:] for row in rows(*kind_totals_sql(spec))}
    zero = (0, 0, 0, 0, 0)
    by_kind = {kind: totals.get(kind, zero) for kind in kinds}
    overall = tuple(sum(values[i] for values in by_kind.values()) for i in range(5))

    # Eligible (uncovered) on-demand usage per service, per kind and for any kind.
    eligible: dict[str, dict[str, float]] = {}
    if coverage_ok:
        eligible = {label: {} for label in [*kinds, "all"]}
        for label, service, cost in rows(
            *eligible_sql(spec, kinds, od_column)
        ):
            eligible[label][service] = cost
    covered_rows = rows(*covered_by_service_sql(spec))
    covered_service: dict[str, float] = {}
    covered_kind: dict[tuple[str, str], float] = {}
    for service, kind, value in covered_rows:
        covered_service[service] = covered_service.get(service, 0.0) + float(value)
        covered_kind[(service, kind)] = float(value)

    def coverage_of(label: str, covered_total: float) -> dict:
        uncovered = sum(eligible[label].values()) if label in eligible else None
        return {
            "eligible_on_demand_cost": uncovered,
            "coverage": (
                coverage(covered_total, uncovered)
                if uncovered is not None and has_od
                else None
            ),
        }

    kind_rows = []
    for kind in kinds:
        kind_rows.append(
            {"kind": kind, **bucket(by_kind[kind]), **coverage_of(kind, by_kind[kind][0])}
        )
    total = {"kind": "all", **bucket(overall), **coverage_of("all", overall[0])}

    series = [
        {"period": row[0].isoformat(), "kind": row[1], **bucket(row[2:])}
        for row in rows(*series_sql(spec))
    ]

    services = set(covered_service) | set(eligible.get("all", {}))
    by_service = []
    for service in services:
        covered = covered_service.get(service, 0.0)
        uncovered = eligible["all"].get(service, 0.0) if "all" in eligible else None
        by_service.append(
            {
                "service": service,
                "covered_on_demand_cost": covered,
                "eligible_on_demand_cost": uncovered,
                "coverage": (
                    coverage(covered, uncovered)
                    if uncovered is not None and has_od
                    else None
                ),
            }
        )
    by_service.sort(
        key=lambda r: (-(r["covered_on_demand_cost"] + (r["eligible_on_demand_cost"] or 0)), r["service"])
    )

    limit = ROWS_MAX
    arn_rows = rows(*arn_sql(spec, limit + 1))
    arns = [
        {"arn": r[0], "kind": r[1], "term": r[2], "offering": r[3], **bucket(r[4:])}
        for r in arn_rows[:limit]
    ]

    return {
        "granularity": spec.granularity if spec.granularity in ("day", "week", "month") else "day",
        "kinds": kinds,
        "filters_ignored": ignored,
        "coverage_available": coverage_ok and has_od,
        "savings_available": has_od,
        "total": total,
        "by_kind": kind_rows,
        "series": series,
        "coverage_by_service": by_service,
        "commitments": arns,
        "commitments_more": len(arn_rows) > limit,
    }
