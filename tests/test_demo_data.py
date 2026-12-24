"""The demo export that ``curviz.demo`` writes (plan chunk 0.1)."""

import datetime as dt
import json
from pathlib import Path

import duckdb

from curviz.query import Filter, QuerySpec
from report import report

# The layout the plan asks for: 13 billing periods ending November 2026.
FIRST_DAY = dt.date(2025, 11, 1)
LAST_DAY = dt.date(2026, 11, 30)
FIRST_PERIOD = "2025-11"
LAST_PERIOD = "2026-11"
PERIODS = 13
DAYS = (LAST_DAY - FIRST_DAY).days + 1

LINE_ITEM_TYPES = {
    "Usage",
    "Tax",
    "Credit",
    "Refund",
    "Fee",
    "DiscountedUsage",
    "RIFee",
    "SavingsPlanCoveredUsage",
    "SavingsPlanRecurringFee",
    "SavingsPlanNegation",
}

# Every column a later chunk reads: the dimensions of 1.1, the resource table
# and the commitment summary of 6.1.
LATER_COLUMNS = {
    "line_item_usage_account_name",
    "bill_payer_account_id",
    "line_item_usage_type",
    "line_item_operation",
    "product_product_family",
    "product_instance_type",
    "pricing_term",
    "bill_billing_entity",
    "line_item_usage_amount",
    "pricing_public_on_demand_cost",
    "line_item_resource_id",
    "line_item_net_unblended_cost",
    "savings_plan_savings_plan_a_r_n",
    "savings_plan_total_commitment_to_date",
    "savings_plan_used_commitment",
    "savings_plan_savings_plan_effective_cost",
    "savings_plan_net_savings_plan_effective_cost",
    "reservation_reservation_a_r_n",
    "reservation_effective_cost",
    "reservation_net_effective_cost",
    "reservation_unused_amortized_upfront_fee_for_billing_period",
    "reservation_unused_recurring_fee",
}


def _parquet(path: Path) -> str:
    """A DuckDB scan of every Parquet file of the export, independent of curviz."""
    return "read_parquet('%s', hive_partitioning = false)" % (
        path / "data" / "BILLING_PERIOD=*" / "*.parquet"
    )


def _query(path: Path, sql: str):
    db = duckdb.connect()
    try:
        db.execute("set timezone = 'UTC'")
        return db.execute(sql).fetchall()
    finally:
        db.close()


def _columns(path: Path) -> set[str]:
    return {row[0] for row in _query(path, f"describe select * from {_parquet(path)}")}


# --- size, shape and speed ------------------------------------------------


def test_generation_fits_the_budget(demo_export):
    assert demo_export.seconds < 30, "generating the demo export must take under 30 s"
    assert 100_000 < demo_export.rows < 2_000_000, "the export must stay under two million rows"
    files = sorted((demo_export.path / "data").rglob("*.parquet"))
    assert len(files) == PERIODS
    assert demo_export.files == PERIODS and demo_export.written == demo_export.rows


def test_thirteen_billing_periods_with_a_manifest_each(demo_export):
    names = sorted(p.name for p in (demo_export.path / "metadata").glob("BILLING_PERIOD=*"))
    assert len(names) == PERIODS
    assert names[0] == f"BILLING_PERIOD={FIRST_PERIOD}"
    assert names[-1] == f"BILLING_PERIOD={LAST_PERIOD}"
    months = [dt.date.fromisoformat(name.split("=")[1] + "-01") for name in names]
    assert all(
        (later.year - earlier.year) * 12 + later.month - earlier.month == 1
        for earlier, later in zip(months, months[1:])
    ), "the periods are consecutive months"

    counted = 0
    for name in names:
        manifest_path = next((demo_export.path / "metadata" / name).glob("*Manifest.json"))
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        assert set(manifest) >= {"exportName", "billingPeriod", "dataFiles", "rowCount", "columns"}
        assert manifest["exportName"] == "curviz-demo"
        assert manifest["billingPeriod"]["start"].endswith("T00:00:00Z")
        assert manifest["rowCount"] > 0
        assert manifest["columns"], "the manifest lists the columns it wrote"
        for entry in manifest["dataFiles"]:
            assert (demo_export.path / entry).is_file(), entry
        counted += manifest["rowCount"]
    assert counted == demo_export.rows


def test_the_dataset_loads_every_period(demo_dataset, demo_export):
    summary = report(demo_dataset)
    assert demo_dataset.file_count == PERIODS
    assert demo_dataset.currency == "USD"
    assert demo_dataset.warnings == []
    assert summary["start"] == FIRST_DAY.isoformat()
    assert summary["end"] == LAST_DAY.isoformat()
    assert summary["line_items"] == demo_export.rows
    # Every day of the range has a series entry, so charts never skip a gap.
    assert len(demo_dataset.query(QuerySpec(granularity="day"))["rows"]) == DAYS


# --- measures -------------------------------------------------------------


def test_all_four_measures_are_present_and_add_up(demo_dataset):
    assert demo_dataset.measures == ["unblended", "net", "amortized", "net_amortized"]
    totals = {m: report(demo_dataset, measure=m)["total"] for m in demo_dataset.measures}
    assert totals["unblended"] > 1_000_000, "the demo must be big enough to matter"
    assert totals["net"] < totals["unblended"], "the net measure carries the private discount"
    assert 0 < totals["amortized"]
    assert totals["net_amortized"] < totals["unblended"]
    assert demo_dataset.default_measure == "net_amortized"


def test_every_line_item_type_appears(demo_export):
    found = {
        row[0]
        for row in _query(
            demo_export.path,
            f"select distinct line_item_line_item_type from {_parquet(demo_export.path)}",
        )
    }
    assert found == LINE_ITEM_TYPES


def test_credits_and_refunds_are_negative_and_tax_positive(demo_dataset):
    by_type = {
        row["name"]: row["cost"]
        for row in report(demo_dataset, measure="unblended")["breakdowns"]["charge_type"]
    }
    assert by_type["Credit"] < 0
    assert by_type["Refund"] < 0
    assert by_type["Tax"] > 0
    assert by_type["SavingsPlanNegation"] < 0, "the negation nets out the on-demand part"


def test_marketplace_and_credit_lines_can_be_excluded(demo_dataset):
    everything = report(demo_dataset)["total"]
    assert report(demo_dataset, show_marketplace=False)["total"] < everything
    assert report(demo_dataset, show_credits=False)["total"] > everything


def test_demo_ec2_has_many_instance_types_and_spot_usage(demo_dataset):
    ec2_instances = (
        Filter("service", "in", ("AmazonEC2",)),
        Filter("instance_type", "not_in", ("(none)",)),
    )
    instances = demo_dataset.query(
        QuerySpec(measure="unblended", group_by=("instance_type",), filters=ec2_instances)
    )
    types = {row[0] for row in instances["rows"]}
    assert len(types) >= 10, types

    options = demo_dataset.query(
        QuerySpec(measure="unblended", group_by=("purchase_option",), filters=ec2_instances)
    )
    costs = {row[0]: row[1] for row in options["rows"]}
    assert costs.get("Spot", 0) > 0
    total = sum(costs.values())
    assert 0.03 < costs["Spot"] / total < 0.15, costs


def test_commitment_rows_carry_the_formula_columns(demo_export):
    savings_plan, reservations = _query(
        demo_export.path,
        f"""
        select
          count(*) filter (where savings_plan_savings_plan_a_r_n is not null),
          count(*) filter (where reservation_reservation_a_r_n is not null)
        from {_parquet(demo_export.path)}
        """,
    )[0]
    assert savings_plan > 0 and reservations > 0
    used, commitment = _query(
        demo_export.path,
        f"""
        select sum(savings_plan_used_commitment), sum(savings_plan_total_commitment_to_date)
        from {_parquet(demo_export.path)}
        where line_item_line_item_type = 'SavingsPlanRecurringFee'
        """,
    )[0]
    assert 0 < used < commitment, "an unused part keeps utilization below 100%"


# --- dimensions, tags and resources ---------------------------------------


def test_dimensions_have_the_shapes_later_chunks_expect(demo_dataset):
    counts = {d["key"]: d["count"] for d in demo_dataset.meta()["dimensions"]}
    assert counts["service"] == 15
    assert counts["account"] == 6
    assert counts["region"] == 5, "four regions plus (none) for tax and credit lines"
    services = [v["value"] for v in demo_dataset.values("service", limit=100)["values"]]
    assert "AmazonEC2" in services
    assert "AmazonRoute53" in services


def test_tags_cover_every_key_but_leave_part_of_the_spend_untagged(demo_export, demo_dataset):
    assert demo_dataset.tag_keys() == [
        "user_app",
        "user_cost-center",
        "user_env",
        "user_team",
    ]
    untagged, total = _query(
        demo_export.path,
        f"""
        select
          sum(line_item_unblended_cost) filter (where len(map_keys(resource_tags)) = 0),
          sum(line_item_unblended_cost)
        from {_parquet(demo_export.path)}
        """,
    )[0]
    assert 0.10 < untagged / total < 0.50, "roughly 30% of spend should be untagged"


def test_pricing_term_and_purchase_option_match_cur2(demo_export):
    assert "pricing_purchase_option" in _columns(demo_export.path)
    rows = _query(
        demo_export.path,
        f"""
        select line_item_line_item_type, pricing_term
        from {_parquet(demo_export.path)}
        group by 1, 2
        """,
    )
    terms: dict[str, set[str | None]] = {}
    for charge_type, term in rows:
        terms.setdefault(charge_type, set()).add(term)
    assert terms == {
        "Usage": {"OnDemand", "Spot"},
        "DiscountedUsage": {"Reserved"},
        "SavingsPlanCoveredUsage": {"OnDemand"},
        "SavingsPlanNegation": {"OnDemand"},
        "SavingsPlanRecurringFee": {"Reserved"},
        "RIFee": {"Reserved"},
        "Tax": {None},
        "Credit": {"OnDemand"},
        "Refund": {"OnDemand"},
        "Fee": {"OnDemand"},
    }
    spot_not_spot_usage, spot_usage_not_spot = _query(
        demo_export.path,
        f"""
        select
          count(*) filter (where pricing_term = 'Spot'
              and line_item_usage_type not like 'SpotUsage:%'),
          count(*) filter (where line_item_usage_type like 'SpotUsage:%'
              and pricing_term is distinct from 'Spot')
        from {_parquet(demo_export.path)}
        """,
    )[0]
    assert spot_not_spot_usage == 0, "Spot pricing_term only on SpotUsage lines"
    assert spot_usage_not_spot == 0, "every SpotUsage line has pricing_term Spot"
    covered_with_option = _query(
        demo_export.path,
        f"""
        select count(*)
        from {_parquet(demo_export.path)}
        where line_item_line_item_type = 'SavingsPlanCoveredUsage'
          and pricing_purchase_option is not null
        """,
    )[0][0]
    assert covered_with_option == 0, "pricing_purchase_option is NULL on covered usage"


def test_resource_ids_are_populated_and_reused(demo_export):
    resources, rows = _query(
        demo_export.path,
        f"""
        select count(distinct line_item_resource_id),
               count(*) filter (where line_item_resource_id is not null)
        from {_parquet(demo_export.path)}
        """,
    )[0]
    assert 200 <= resources <= 900, "a few hundred resources, not one per line item"
    assert rows > 100_000, "resource lines are the bulk of the export"


def test_columns_needed_by_later_chunks_exist(demo_export):
    missing = LATER_COLUMNS - _columns(demo_export.path)
    assert not missing, f"missing columns for chunks 1.1 and 6.1: {sorted(missing)}"


def test_values_span_a_cent_to_a_million(demo_export):
    smallest = _query(
        demo_export.path,
        f"""
        select min(abs(line_item_unblended_cost))
        from {_parquet(demo_export.path)}
        where line_item_unblended_cost <> 0
        """,
    )[0][0]
    assert smallest < 0.01, "some line items cost a fraction of a cent"
    monthly = _query(
        demo_export.path,
        f"""
        select round(sum(line_item_unblended_cost))
        from {_parquet(demo_export.path)}
        where line_item_product_code = 'AmazonEC2'
          and date_trunc('month', line_item_usage_start_date) = date '2026-11-01'
        """,
    )[0][0]
    assert monthly > 1_000_000, "the biggest service bills over a million dollars a month"


# --- determinism ----------------------------------------------------------


def test_generation_is_deterministic(demo_generator, tmp_path):
    first, second = tmp_path / "first", tmp_path / "second"
    demo_generator.generate(first, months=2)
    demo_generator.generate(second, months=2)

    def fingerprint(export: Path) -> list[tuple]:
        return _query(
            export,
            f"""
            select date_trunc('month', line_item_usage_start_date)::date as month,
                   line_item_line_item_type,
                   count(*),
                   round(sum(line_item_unblended_cost), 6)
            from {_parquet(export)}
            group by 1, 2 order by 1, 2
            """,
        )

    assert fingerprint(first), "a two-month export still has line items"
    assert fingerprint(first) == fingerprint(second)


def test_totals_are_sensible(demo_dataset):
    result = report(demo_dataset)
    assert result["measure"] == "net_amortized"
    assert demo_dataset.currency == "USD"
    assert result["total"] > 1_000_000
    assert (result["start"], result["end"]) == ("2025-11-01", "2026-11-30")
    assert demo_dataset.file_count == PERIODS
    assert "AmazonEC2" in {row["name"] for row in result["breakdowns"]["service"]}


def test_scale_multiplies_the_resources(demo_generator, tmp_path):
    """`--scale n` adds replicas; the resources of scale 1 are a subset of the larger export."""
    one, three = tmp_path / "one", tmp_path / "three"
    small = demo_generator.generate(one, months=1)
    large = demo_generator.generate(three, months=1, scale=3)
    assert 2.5 * small["rows"] < large["rows"] <= 3 * small["rows"]

    def resources(path):
        return {
            row[0]
            for row in duckdb.sql(
                f"select distinct line_item_resource_id from read_parquet('{path}/data/*/*.parquet')"
                " where line_item_resource_id is not null"
            ).fetchall()
        }

    assert resources(one) < resources(three)


def test_scale_must_be_positive(demo_generator, tmp_path):
    import pytest

    with pytest.raises(ValueError):
        demo_generator.generate(tmp_path / "zero", months=1, scale=0)
