"""The `billing` view: its columns, and what it says about an export that lacks some."""

from importlib.resources import files

import pytest

from curviz.billing import (
    AMORTIZED_COLUMNS,
    MEASURE_COLUMNS,
    NET_AMORTIZED_COLUMNS,
    NET_COLUMNS,
    RESOURCE_COLUMN,
    SUMMED,
    TAGS_COLUMN,
    billing_view,
    summary_sql,
)
from curviz.dimensions import DIMENSIONS
from curviz.sources import REQUIRED

SMALLEST = dict.fromkeys(REQUIRED, "VARCHAR")
FULL = dict.fromkeys(
    [
        *REQUIRED,
        *(d.source for d in DIMENSIONS if d.source),
        *SUMMED.values(),
        *AMORTIZED_COLUMNS,
        *NET_AMORTIZED_COLUMNS,
        "line_item_currency_code",
        TAGS_COLUMN,
        RESOURCE_COLUMN,
    ],
    "VARCHAR",
)


def names(select: list[str]) -> list[str]:
    return [expression.rsplit(" as ", 1)[1] for expression in select]


def test_a_full_export_has_everything_and_no_warning():
    view = billing_view(FULL, net_cost_filled=True)

    assert view.warnings == []
    assert view.measures == list(MEASURE_COLUMNS)
    optional = {d.key for d in DIMENSIONS} - {"service"}  # every export has a service
    assert view.has == optional | set(SUMMED) | {"tags", "resources"}


def test_the_view_has_every_summary_column_whatever_the_export_lacks():
    full = billing_view(FULL, net_cost_filled=True)
    small = billing_view(SMALLEST, net_cost_filled=False)

    extra = {MEASURE_COLUMNS[m] for m in ("net", "amortized", "net_amortized")}
    assert set(names(small.select)) == set(names(full.select)) - extra
    assert len(set(names(full.select))) == len(full.select)
    assert small.has == set()
    assert small.measures == ["unblended"]


@pytest.mark.parametrize("dimension", [d for d in DIMENSIONS if d.source and d.key != "service"])
def test_a_missing_dimension_column_hides_only_what_needs_it(dimension):
    types = {name: kind for name, kind in FULL.items() if name != dimension.source}
    view = billing_view(types, net_cost_filled=True)

    hidden = billing_view(FULL, net_cost_filled=True).has - view.has
    # The purchase option is worked out from the charge type.
    assert hidden == {dimension.key} | (
        {"purchase_option"} if dimension.key == "charge_type" else set()
    )
    assert f"coalesce('(none)') as {dimension.key}" in view.select
    label = dimension.key.replace("_", " ")
    assert f"No {dimension.source} column, so {label} is hidden." in view.warnings


def test_net_amortized_cost_without_net_columns_is_explained():
    types = {name: kind for name, kind in FULL.items() if name not in NET_COLUMNS}
    view = billing_view(types, net_cost_filled=False)

    assert view.measures == ["unblended", "amortized", "net_amortized"]
    assert view.warnings == ["No net cost columns, so net amortized cost matches amortized cost."]


@pytest.mark.parametrize("table", ["daily", "monthly", "resource_monthly"])
def test_the_summary_files_name_every_dimension_and_measure(table):
    text = files("curviz").joinpath(f"sql/{table}.sql").read_text(encoding="utf-8")
    sql = summary_sql(text, table, ["unblended", "amortized"])

    assert "{" not in sql
    kept = [d.key for d in DIMENSIONS if d.resources or table != "resource_monthly"]
    assert ", ".join(kept) in sql
    assert "sum(cost) as cost,\n       sum(cost_amortized) as cost_amortized,\n" in sql
