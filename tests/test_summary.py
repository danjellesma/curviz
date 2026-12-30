"""The wider summary table of plan chunk 1.1: extra dimensions, summed columns, resources."""

import json
import os
import shutil
from pathlib import Path

import duckdb
import pytest

from curviz.data import Dataset
from curviz.dimensions import DIMENSIONS
from curviz.sources import discover
from report import report

FIXTURE = Path(__file__).parent / "fixtures" / "solo"

# The dimensions chunk 1.1 adds to `daily`, and the summed columns next to the measures.
NEW_DIMENSIONS = {
    "account_name",
    "payer_account",
    "usage_type",
    "operation",
    "product_family",
    "instance_type",
    "purchase_option",
    "pricing_term",
    "billing_entity",
}
SUMMED = {"usage_amount", "public_on_demand_cost"}


def direct(sources: list[str], sql: str):
    """Run SQL over the export's Parquet files, independent of curviz."""
    listing = ", ".join("'" + source.replace("'", "''") + "'" for source in sources)
    db = duckdb.connect()
    try:
        db.execute("set timezone = 'UTC'")
        source = f"read_parquet([{listing}], union_by_name = true, hive_partitioning = false)"
        return db.execute(sql.format(src=source)).fetchall()
    finally:
        db.close()


def copy_without(sources: list[str], out: Path, *dropped: str) -> Path:
    """A copy of the export that lacks the given columns, at the usual layout."""
    listing = ", ".join("'" + source.replace("'", "''") + "'" for source in sources)
    keep = ", ".join(f"'{name}'" for name in dropped)
    out.parent.mkdir(parents=True, exist_ok=True)
    db = duckdb.connect()
    try:
        db.execute("set timezone = 'UTC'")
        db.execute(
            f"copy (select * exclude ({keep}) from "
            f"read_parquet([{listing}], union_by_name = true, hive_partitioning = false)) "
            f"to '{out}' (format parquet)"
        )
    finally:
        db.close()
    return out


def cached_tables(path: Path) -> set[str]:
    db = duckdb.connect()
    try:
        db.execute(f"attach '{path}' as cached (read_only)")
        return {
            row[0]
            for row in db.execute(
                "select table_name from duckdb_tables() where database_name = 'cached'"
            ).fetchall()
        }
    finally:
        db.close()


DAILY_FINGERPRINT = """
select day, currency, service, account, region, charge_type, account_name, payer_account,
       usage_type, operation, product_family, instance_type, purchase_option, pricing_term,
       billing_entity,
       sum(cost), sum(cost_net), sum(usage_amount), sum(public_on_demand_cost), sum(line_items)
from daily group by all order by all
"""

RESOURCE_FINGERPRINT = """
select month, resource_id, service, account, region, usage_type,
       sum(cost), sum(cost_net), sum(line_items)
from resource_monthly group by all order by all
"""


# --- the columns the demo data must carry --------------------------------


def test_demo_data_has_every_new_column(demo_dataset):
    assert NEW_DIMENSIONS <= demo_dataset.has
    assert SUMMED | {"resources"} <= demo_dataset.has

    daily = {row[0] for row in demo_dataset._rows("describe daily")}
    assert NEW_DIMENSIONS | SUMMED <= daily

    monthly = {row[0] for row in demo_dataset._rows("describe resource_monthly")}
    assert {"month", "resource_id", "service", "account", "region", "usage_type", "line_items"} <= monthly
    assert {"cost", "cost_net", "cost_amortized", "cost_net_amortized"} <= monthly


def test_an_export_without_usage_type_loads_and_reports_it_missing(tmp_path):
    sources = discover(FIXTURE)[0]
    copy_without(sources, tmp_path / "data" / "BILLING_PERIOD=2026-10" / "f.parquet", "line_item_usage_type")

    dataset = Dataset(tmp_path)

    assert "usage_type" not in dataset.has
    assert any("line_item_usage_type" in w for w in dataset.warnings)
    assert dataset._rows("select distinct usage_type from daily") == [("(none)",)]
    assert report(dataset)["total"] == pytest.approx(report(Dataset(FIXTURE))["total"])


def test_the_resource_table_is_absent_without_a_resource_id(tmp_path):
    sources = discover(FIXTURE)[0]
    copy_without(sources, tmp_path / "data" / "BILLING_PERIOD=2026-10" / "f.parquet", "line_item_resource_id")

    dataset = Dataset(tmp_path)

    assert "resources" not in dataset.has
    assert any("line_item_resource_id" in w for w in dataset.warnings)
    with pytest.raises(duckdb.CatalogException):
        dataset._rows("select count(*) from resource_monthly")


# --- the summed columns ---------------------------------------------------


def test_the_summed_columns_match_the_files(demo_dataset, demo_export):
    sources = discover(demo_export.path)[0]

    usage, public = direct(
        sources, "select sum(line_item_usage_amount), sum(pricing_public_on_demand_cost) from {src}"
    )[0]
    got = demo_dataset._rows("select sum(usage_amount), sum(public_on_demand_cost) from daily")[0]
    assert got[0] == pytest.approx(usage)
    assert got[1] == pytest.approx(public)
    assert usage > 0 and public > 0

    # Grouped as well, so a wrong group key cannot hide behind a matching total.
    per_service = direct(
        sources,
        "select line_item_product_code, sum(pricing_public_on_demand_cost) "
        "from {src} group by 1 order by 1",
    )
    mine = demo_dataset._rows(
        "select service, sum(public_on_demand_cost) from daily group by 1 order by 1"
    )
    assert [row[0] for row in mine] == [row[0] for row in per_service]
    assert [row[1] for row in mine] == pytest.approx([row[1] for row in per_service])


# --- the resource table ---------------------------------------------------


def test_resource_monthly_matches_the_files(demo_dataset, demo_export):
    sources = discover(demo_export.path)[0]

    expected = direct(
        sources,
        """
        select date_trunc('month', line_item_usage_start_date)::date, line_item_resource_id,
               line_item_product_code, line_item_usage_account_id, product_region_code,
               line_item_usage_type, sum(line_item_unblended_cost), count(*)
        from {src}
        where coalesce(line_item_resource_id, '') <> ''
        group by all order by all
        """,
    )
    mine = demo_dataset._rows(
        """
        select month, resource_id, service, account, region, usage_type,
               sum(cost), sum(line_items)
        from resource_monthly group by all order by all
        """
    )

    assert len(mine) == len(expected) > 1_000
    for got, want in zip(mine, expected):
        assert got[:6] == want[:6]
        assert got[6] == pytest.approx(want[6])
        assert got[7] == want[7]


def test_resource_monthly_keeps_only_named_resources(demo_dataset):
    empty, distinct = demo_dataset._rows(
        "select count(*) filter (where resource_id = ''), count(distinct resource_id) "
        "from resource_monthly"
    )[0]

    assert empty == 0
    assert 200 <= distinct <= 900, "a few hundred resources, not one per line item"


# --- meta -----------------------------------------------------------------


def test_meta_reports_the_range_accounts_and_dimension_counts(demo_dataset, demo_export):
    meta = demo_dataset.meta()
    sources = discover(demo_export.path)[0]

    assert meta["date_min"] == "2025-11-01"
    assert meta["date_max"] == "2026-11-30"

    pairs = direct(
        sources,
        "select line_item_usage_account_id, max(line_item_usage_account_name) from {src} group by 1",
    )
    assert meta["account_names"] == {key: value for key, value in pairs if value}

    assert [d["key"] for d in meta["dimensions"]] == [
        d.key for d in DIMENSIONS if d.key == "service" or d.key in demo_dataset.has
    ]
    assert all(d["label"] for d in meta["dimensions"])
    counts = {d["key"]: d["count"] for d in meta["dimensions"]}
    assert counts["service"] == 15
    assert counts["account"] == 6
    assert counts["usage_type"] > 15
    assert counts["instance_type"] > 1

    json.dumps(meta)  # the API sends it as it is, so no date may reach it unserialized


def test_meta_offers_only_the_dimensions_the_files_have(tmp_path):
    out = tmp_path / "small.parquet"
    duckdb.connect().execute(
        f"copy (select line_item_usage_start_date, line_item_unblended_cost, "
        f"line_item_product_code from read_parquet('{FIXTURE}/cur2/data/*/*.parquet', "
        f"hive_partitioning = false)) to '{out}' (format parquet)"
    )

    meta = Dataset(out).meta()

    assert [d["key"] for d in meta["dimensions"]] == ["service"]
    assert meta["dimensions"][0]["label"] == "Service"
    assert meta["account_names"] == {}
    assert meta["date_min"] == "2026-10-01"
    assert meta["date_max"] == "2026-10-30"
    assert "resources" not in meta["has"]


# --- the cache ------------------------------------------------------------


def test_the_cache_round_trips_both_tables(tmp_path):
    root = tmp_path / "export"
    shutil.copytree(FIXTURE, root)

    first = Dataset(root)
    assert first.cached is False
    saved = sorted(Path(os.environ["CURVIZ_CACHE_DIR"]).glob("*.duckdb"))
    assert saved, "the first load should have written a cache"
    assert {"daily", "resource_monthly", "load_meta"} <= cached_tables(saved[0])

    second = Dataset(root)

    assert second.cached is True
    assert second.has == first.has and "resources" in second.has
    assert second.measures == first.measures
    assert second._rows(DAILY_FINGERPRINT) == first._rows(DAILY_FINGERPRINT)
    assert second._rows(RESOURCE_FINGERPRINT) == first._rows(RESOURCE_FINGERPRINT)
    assert second._rows(RESOURCE_FINGERPRINT)
    assert second.meta() == first.meta() | {"cached": True, "cache_status": "hit"}


def test_meta_reports_where_the_summary_came_from(tmp_path):
    """The Data tab's cache line: a build, then a hit, and a deliberate miss."""
    root = tmp_path / "export"
    shutil.copytree(FIXTURE, root)

    built = Dataset(root)
    assert built.cached is False
    assert built.meta()["cache_status"] == "built"

    hit = Dataset(root)
    assert hit.cached is True
    assert hit.meta()["cache_status"] == "hit"

    miss = Dataset(root, cache=False)
    assert miss.cached is False
    assert miss.meta()["cache_status"] == "miss"
