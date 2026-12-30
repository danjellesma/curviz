"""The `billing` view: what each line of an export counts as in the summary tables.

Pure SQL text, built from the columns an export has. `Dataset._load` runs it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from curviz.dimensions import DIMENSIONS
from curviz.query import RESOURCE_COLUMNS, literal, region_sources
from curviz.sources import REQUIRED

# The value of a dimension on a line that leaves it blank.
NONE = "(none)"

TAGS_COLUMN = "resource_tags"
CURRENCY_COLUMN = "line_item_currency_code"
NET_COST_COLUMN = "line_item_net_unblended_cost"

# Summed billing columns -> source column. Not dimensions: `daily` sums them, and they
# are 0 when the source is missing. `public_on_demand_cost` feeds the discounts tab.
SUMMED = {
    "usage_amount": "line_item_usage_amount",
    "public_on_demand_cost": "pricing_public_on_demand_cost",
}

# The columns that bound a line's billing period: its first instant, and the next period's.
PERIOD_COLUMNS = ("bill_billing_period_start_date", "bill_billing_period_end_date")

# The column naming a resource, for the monthly resource table.
RESOURCE_COLUMN = "line_item_resource_id"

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

# The net columns among them. Without any, net amortized cost equals amortized cost.
NET_COLUMNS = tuple(c for c in NET_AMORTIZED_COLUMNS if "_net_" in c)

# measure name -> column in `daily`
MEASURE_COLUMNS = {
    "unblended": "cost",
    "net": "cost_net",
    "amortized": "cost_amortized",
    "net_amortized": "cost_net_amortized",
}


@dataclass
class BillingView:
    """The view's select list, and what the export can show with it."""

    select: list[str] = field(default_factory=list)
    has: set[str] = field(default_factory=set)
    measures: list[str] = field(default_factory=lambda: ["unblended"])
    warnings: list[str] = field(default_factory=list)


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


def billing_view(types: dict[str, str], net_cost_filled: bool) -> BillingView:
    """The view for an export with the columns of `types` (column to DuckDB type).

    Every summary column is always there: one the export lacks is '(none)', 0 or an empty tag
    map, with a warning. `net_cost_filled` says whether some line has a net unblended cost.
    """
    view = BillingView()
    view.select.append(f"{day_expression(types)} as day")
    _add_currency(view, types)
    view.select.append(f"{_marketplace(types)} as marketplace")
    _add_dimensions(view, types)
    _add_tags(view, types)
    _add_summed(view, types)
    _add_measures(view, types, net_cost_filled)
    _add_resource(view, types)
    return view


def _add_currency(view: BillingView, types: dict[str, str]) -> None:
    if CURRENCY_COLUMN in types:
        view.select.append(f"coalesce({CURRENCY_COLUMN}, 'USD') as currency")
    else:
        view.select.append("'USD' as currency")
        view.warnings.append("No currency column; assuming USD.")


def _marketplace(types: dict[str, str]) -> str:
    """A line is marketplace spend when the billing entity names AWS Marketplace, or when its
    product code is AWS Marketplace itself. The entity column is optional."""
    terms = []
    if "bill_billing_entity" in types:
        terms.append("coalesce(bill_billing_entity, '') ilike '%marketplace%'")
    terms.append("coalesce(line_item_product_code, '') = 'AWSMarketplace'")
    return "(" + " or ".join(terms) + ")"


def _hidden(source: str, name: str) -> str:
    return f"No {source} column, so {name.replace('_', ' ')} is hidden."


def _add_dimensions(view: BillingView, types: dict[str, str]) -> None:
    for dimension in DIMENSIONS:
        key, source = dimension.key, dimension.source
        if source is None:
            continue
        if key == "region":
            values = region_sources(types)
        else:
            values = [f"nullif({source}, '')"] if source in types else []
        if not values:
            view.warnings.append(_hidden(source, key))
        elif source not in REQUIRED:  # `has` lists only what an export may lack
            view.has.add(key)
        view.select.append(f"coalesce({', '.join([*values, literal(NONE)])}) as {key}")
    # `purchase_option` is derived in daily.sql from charge_type and usage_type.
    if "charge_type" in view.has:
        view.has.add("purchase_option")


def _add_tags(view: BillingView, types: dict[str, str]) -> None:
    if TAGS_COLUMN in types:
        view.has.add("tags")
        view.select.append(f"{TAGS_COLUMN} as tags")
    else:
        view.warnings.append(_hidden(TAGS_COLUMN, "tags"))
        view.select.append("null::map(varchar, varchar) as tags")


def _add_summed(view: BillingView, types: dict[str, str]) -> None:
    for name, source in SUMMED.items():
        if source in types:
            view.has.add(name)
            view.select.append(f"coalesce({source}, 0) as {name}")
        else:
            view.select.append(f"0 as {name}")


def _add_measures(view: BillingView, types: dict[str, str], net_cost_filled: bool) -> None:
    """The cost measures, computed once per line."""

    def add(measure: str, expression: str) -> None:
        view.measures.append(measure)
        view.select.append(f"coalesce({expression}, 0) as {MEASURE_COLUMNS[measure]}")

    view.select.append(f"line_item_unblended_cost as {MEASURE_COLUMNS['unblended']}")
    if net_cost_filled:
        add("net", NET_COST_COLUMN)
    if "line_item_line_item_type" not in types:
        return

    absent = [c for c in AMORTIZED_COLUMNS if c not in types]
    if absent:
        view.warnings.append(
            f"No {', '.join(absent)} column{'s' if len(absent) > 1 else ''}, "
            "so amortized cost counts them as 0."
        )
    values = {c: (c if c in types else "0") for c in AMORTIZED_COLUMNS}
    if "reservation_reservation_a_r_n" not in types:
        values["reservation_reservation_a_r_n"] = "''"  # text, so Fee rows keep their cost
    add("amortized", AMORTIZED.format(**values))

    if not any(c in types for c in NET_COLUMNS):
        view.warnings.append("No net cost columns, so net amortized cost matches amortized cost.")
    net_values = {c: (c if c in types else "null") for c in NET_AMORTIZED_COLUMNS}
    add("net_amortized", NET_AMORTIZED.format(**net_values))


def _add_resource(view: BillingView, types: dict[str, str]) -> None:
    # Only resources that some line names are listed, so '' marks "no resource".
    if RESOURCE_COLUMN in types:
        view.has.add("resources")
        view.select.append(f"coalesce({RESOURCE_COLUMN}, '') as resource_id")
    else:
        view.select.append("'' as resource_id")
        view.warnings.append(
            f"No {RESOURCE_COLUMN} column, so the monthly resource table is hidden."
        )


def summary_sql(text: str, table: str, measures: list[str]) -> str:
    """Fill the placeholders of a `sql/<table>.sql` file: its dimension columns, and a sum per
    measure of this export."""
    keys = RESOURCE_COLUMNS if table == "resource_monthly" else [d.key for d in DIMENSIONS]
    columns = [MEASURE_COLUMNS[measure] for measure in measures]
    return text.replace("{dimensions}", ", ".join(keys)).replace(
        "{measures}", ",\n       ".join(f"sum({c}) as {c}" for c in columns)
    )
