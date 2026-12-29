"""Manifest discovery, the extra cost measures and the summary cache."""

import datetime as dt
import json
import os
import shutil
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb
import pytest

from curviz import cache
from curviz.data import Dataset
from curviz.query import QuerySpec
from curviz.sources import LoadError, discover
from report import report
from helpers import serving, write_parquet

FIXTURE = Path(__file__).parent / "fixtures" / "solo"

DAY = dt.datetime(2026, 10, 1, 12, 0)


def plain_row(cost: float, currency: str = "USD", service: str = "AmazonS3") -> dict:
    return {
        "line_item_usage_start_date": DAY,
        "line_item_unblended_cost": cost,
        "line_item_product_code": service,
        "line_item_currency_code": currency,
    }


PLAIN = {
    "line_item_usage_start_date": "timestamp",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_currency_code": "varchar",
}


def write_manifest(root: Path, version: str, data_files: list[str], period: str = "2026-10") -> Path:
    path = root / "metadata" / f"BILLING_PERIOD={period}" / version / "curgen-cur2-Manifest.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"exportName": "t", "dataFiles": data_files}), encoding="utf-8")
    return path


def tiny_export(root: Path, cost: float = 12.5) -> Path:
    """A minimal export folder with one data file and no manifest."""
    write_parquet(root / "data" / "BILLING_PERIOD=2026-10" / "f-00001.parquet", [plain_row(cost)], PLAIN)
    return root


# --- manifest discovery ---------------------------------------------------


def test_manifest_names_only_the_newer_version(tmp_path):
    older = tmp_path / "data" / "BILLING_PERIOD=2026-10" / "2026-10-01T00-aaa"
    newer = tmp_path / "data" / "BILLING_PERIOD=2026-10" / "2026-10-02T00-bbb"
    write_parquet(older / "export-00001.parquet", [plain_row(10.0)], PLAIN)
    write_parquet(newer / "export-00001.parquet", [plain_row(20.0)], PLAIN)
    prefix = "s3://my-bucket/cost-reports/some-prefix"
    write_manifest(tmp_path, "2026-10-01T00-aaa", [f"{prefix}/data/BILLING_PERIOD=2026-10/2026-10-01T00-aaa/export-00001.parquet"])
    write_manifest(tmp_path, "2026-10-02T00-bbb", [f"{prefix}/data/BILLING_PERIOD=2026-10/2026-10-02T00-bbb/export-00001.parquet"])

    found, warnings = discover(tmp_path)

    assert len(found) == 1 and "2026-10-02T00-bbb" in found[0]
    assert any("manifest" in w and "skipped" in w for w in warnings)
    assert report(Dataset(tmp_path))["total"] == pytest.approx(20.0)


def test_manifest_maps_a_bare_billing_period_path(tmp_path):
    write_parquet(tmp_path / "data" / "BILLING_PERIOD=2026-10" / "f-00001.parquet", [plain_row(3.0)], PLAIN)
    write_manifest(
        tmp_path,
        "v1",
        ["s3://bucket/prefix/BILLING_PERIOD=2026-10/f-00001.parquet"],
    )
    found, _ = discover(tmp_path)
    assert [Path(p).name for p in found] == ["f-00001.parquet"]


def test_manifest_naming_a_missing_file_is_an_error(tmp_path):
    write_parquet(tmp_path / "data" / "BILLING_PERIOD=2026-10" / "v1" / "a.parquet", [plain_row(1.0)], PLAIN)
    write_manifest(
        tmp_path,
        "v1",
        [
            "s3://bucket/p/data/BILLING_PERIOD=2026-10/v1/a.parquet",
            "s3://bucket/p/data/BILLING_PERIOD=2026-10/v1/gone.parquet",
        ],
    )
    with pytest.raises(LoadError, match="1 file.*gone.parquet"):
        discover(tmp_path)


# --- currencies -----------------------------------------------------------


def test_mixed_currencies_still_raise(tmp_path):
    write_parquet(tmp_path / "a.parquet", [plain_row(1.0, "USD")], PLAIN)
    write_parquet(tmp_path / "b.parquet", [plain_row(1.0, "EUR")], PLAIN)
    with pytest.raises(LoadError, match="mix currencies"):
        Dataset(tmp_path)


def test_single_currency_fixture_loads():
    dataset = Dataset(FIXTURE)
    assert dataset.currency == "USD"
    assert dataset.measures == ["unblended", "net", "amortized", "net_amortized"]
    assert dataset.meta()["measures"] == dataset.measures


# --- measures -------------------------------------------------------------

AMORTIZED_TYPES = {
    "line_item_usage_start_date": "timestamp",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "savings_plan_savings_plan_effective_cost": "double",
    "savings_plan_total_commitment_to_date": "double",
    "savings_plan_used_commitment": "double",
    "reservation_effective_cost": "double",
    "reservation_unused_amortized_upfront_fee_for_billing_period": "double",
    "reservation_unused_recurring_fee": "double",
    "reservation_reservation_a_r_n": "varchar",
}


def amortized_row(kind: str, cost: float, **extra) -> dict:
    row = AMORTIZED_TYPES.keys() | {"line_item_usage_start_date", "line_item_product_code"}
    return {
        **{name: None for name in row},
        "line_item_usage_start_date": DAY,
        "line_item_product_code": "AmazonEC2",
        "line_item_line_item_type": kind,
        "line_item_unblended_cost": cost,
        **extra,
    }


def test_amortized_cost_matches_the_hand_computed_total(tmp_path):
    rows = [
        amortized_row("SavingsPlanCoveredUsage", 10.0, savings_plan_savings_plan_effective_cost=4.0),
        amortized_row(
            "SavingsPlanRecurringFee",
            30.0,
            savings_plan_total_commitment_to_date=100.0,
            savings_plan_used_commitment=70.0,
        ),
        amortized_row("SavingsPlanNegation", -10.0),
        amortized_row("SavingsPlanUpfrontFee", 20.0),
        amortized_row("DiscountedUsage", 9.0, reservation_effective_cost=7.0),
        amortized_row(
            "RIFee",
            6.0,
            reservation_unused_amortized_upfront_fee_for_billing_period=1.5,
            reservation_unused_recurring_fee=2.5,
        ),
        amortized_row("Fee", 3.0, reservation_reservation_a_r_n="arn:aws:ri/abc"),
        amortized_row("Fee", 5.0),
        amortized_row("Usage", 2.5),
    ]
    write_parquet(tmp_path / "lines.parquet", rows, AMORTIZED_TYPES)

    dataset = Dataset(tmp_path)

    assert dataset.measures == ["unblended", "amortized", "net_amortized"]
    assert report(dataset, measure="unblended")["total"] == pytest.approx(75.5)
    # 4 + (100 - 70) + 0 + 0 + 7 + (1.5 + 2.5) + 0 + 5 + 2.5
    assert report(dataset, measure="amortized")["total"] == pytest.approx(52.5)
    assert report(dataset, measure="amortized")["measure"] == "amortized"
    with pytest.raises(ValueError, match="net"):
        report(dataset, measure="net")
    with pytest.raises(ValueError, match="not available"):
        report(dataset, measure="bogus")


def test_missing_savings_plan_columns_warn_and_still_load(tmp_path):
    types = {
        "line_item_usage_start_date": "timestamp",
        "line_item_unblended_cost": "double",
        "line_item_product_code": "varchar",
        "line_item_line_item_type": "varchar",
    }
    write_parquet(
        tmp_path / "lines.parquet",
        [
            {"line_item_usage_start_date": DAY, "line_item_unblended_cost": 10.0,
             "line_item_product_code": "AmazonEC2", "line_item_line_item_type": "Usage"},
            {"line_item_usage_start_date": DAY, "line_item_unblended_cost": 4.0,
             "line_item_product_code": "AmazonEC2", "line_item_line_item_type": "SavingsPlanRecurringFee"},
        ],
        types,
    )

    dataset = Dataset(tmp_path)

    assert dataset.measures == ["unblended", "amortized", "net_amortized"]
    assert any("savings_plan_total_commitment_to_date" in w for w in dataset.warnings)
    assert report(dataset, measure="amortized")["total"] == pytest.approx(10.0)


NET_TYPES = {
    "line_item_usage_start_date": "timestamp",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "line_item_net_unblended_cost": "double",
    "savings_plan_savings_plan_effective_cost": "double",
    "savings_plan_net_savings_plan_effective_cost": "double",
    "savings_plan_total_commitment_to_date": "double",
    "savings_plan_used_commitment": "double",
    "savings_plan_amortized_upfront_commitment_for_billing_period": "double",
    "savings_plan_net_amortized_upfront_commitment_for_billing_period": "double",
    "reservation_effective_cost": "double",
    "reservation_net_effective_cost": "double",
    "reservation_unused_amortized_upfront_fee_for_billing_period": "double",
    "reservation_unused_recurring_fee": "double",
    "reservation_net_unused_amortized_upfront_fee_for_billing_period": "double",
    "reservation_net_unused_recurring_fee": "double",
    "reservation_reservation_a_r_n": "varchar",
}


def net_row(kind: str, **values) -> dict:
    return {
        **{name: None for name in NET_TYPES},
        "line_item_usage_start_date": DAY,
        "line_item_product_code": "AmazonEC2",
        "line_item_line_item_type": kind,
        **values,
    }


def test_net_amortized_cost_matches_the_aws_formula(tmp_path):
    rows = [
        net_row("SavingsPlanCoveredUsage", line_item_unblended_cost=10.0,
                savings_plan_savings_plan_effective_cost=4.0,
                savings_plan_net_savings_plan_effective_cost=3.0),
        net_row("SavingsPlanRecurringFee", line_item_unblended_cost=30.0,
                savings_plan_total_commitment_to_date=100.0, savings_plan_used_commitment=70.0,
                savings_plan_amortized_upfront_commitment_for_billing_period=20.0,
                savings_plan_net_amortized_upfront_commitment_for_billing_period=15.0),
        net_row("SavingsPlanNegation", line_item_unblended_cost=-10.0),
        net_row("SavingsPlanUpfrontFee", line_item_unblended_cost=20.0),
        net_row("DiscountedUsage", line_item_unblended_cost=9.0,
                reservation_effective_cost=7.0, reservation_net_effective_cost=5.5),
        net_row("RIFee", line_item_unblended_cost=6.0,
                reservation_unused_amortized_upfront_fee_for_billing_period=1.5,
                reservation_unused_recurring_fee=2.5,
                reservation_net_unused_amortized_upfront_fee_for_billing_period=1.0,
                reservation_net_unused_recurring_fee=2.0),
        net_row("Fee", line_item_unblended_cost=3.0, reservation_reservation_a_r_n="arn:aws:ri/abc"),
        net_row("Fee", line_item_unblended_cost=5.0, line_item_net_unblended_cost=4.0),
        net_row("Usage", line_item_unblended_cost=2.5, line_item_net_unblended_cost=2.0),
        net_row("Tax", line_item_unblended_cost=1.0, line_item_net_unblended_cost=0.8),
        net_row("Credit", line_item_unblended_cost=-0.5, line_item_net_unblended_cost=-0.4),
        net_row("Refund", line_item_unblended_cost=-0.2, line_item_net_unblended_cost=-0.1),
        net_row("BundledDiscount", line_item_unblended_cost=-3.0,
                line_item_net_unblended_cost=-2.5),
    ]
    write_parquet(tmp_path / "lines.parquet", rows, NET_TYPES)

    dataset = Dataset(tmp_path)

    assert dataset.measures == ["unblended", "net", "amortized", "net_amortized"]
    # 3 + (100 - 70) * (15 / 20) + 5.5 + (1 + 2) + 4 + 2 + 0.8 - 0.4 - 0.1
    assert report(dataset, measure="net_amortized")["total"] == pytest.approx(40.3)
    # the non-net amortized formula is unchanged: 4 + 30 + 7 + 4 + 5 + 2.5 + 1 - 0.5 - 0.2 - 3
    assert report(dataset, measure="amortized")["total"] == pytest.approx(49.8)


def test_net_recurring_fee_uses_the_upfront_ratio_or_one(tmp_path):
    # No amortized upfront fee, so the net/amortized ratio is unknown and counts as 1.
    row = net_row(
        "SavingsPlanRecurringFee", line_item_unblended_cost=30.0,
        savings_plan_total_commitment_to_date=100.0, savings_plan_used_commitment=70.0,
        savings_plan_net_amortized_upfront_commitment_for_billing_period=15.0,
    )
    write_parquet(tmp_path / "r.parquet", [row], NET_TYPES)

    assert report(Dataset(tmp_path), measure="net_amortized")["total"] == pytest.approx(30.0)


def test_net_amortized_falls_back_without_net_columns(tmp_path):
    rows = [
        amortized_row("Usage", 10.0),
        amortized_row("SavingsPlanCoveredUsage", 10.0,
                      savings_plan_savings_plan_effective_cost=4.0),
    ]
    write_parquet(tmp_path / "lines.parquet", rows, AMORTIZED_TYPES)

    dataset = Dataset(tmp_path)

    assert report(dataset, measure="net_amortized")["total"] == pytest.approx(
        report(dataset, measure="amortized")["total"]
    )
    assert any("net amortized" in w for w in dataset.warnings)


def test_net_amortized_needs_line_item_type(tmp_path):
    write_parquet(tmp_path / "plain.parquet", [plain_row(5.0)], PLAIN)

    dataset = Dataset(tmp_path)

    assert "net_amortized" not in dataset.measures
    with pytest.raises(ValueError, match="not available"):
        report(dataset, measure="net_amortized")


def test_net_amortized_matches_amortized_when_net_equals_unblended():
    dataset = Dataset(FIXTURE)

    assert report(dataset, measure="net_amortized")["total"] == pytest.approx(
        report(dataset, measure="amortized")["total"]
    )


def test_default_measure_is_net_amortized():
    dataset = Dataset(FIXTURE)

    assert dataset.default_measure == "net_amortized"
    assert report(dataset)["measure"] == "net_amortized"
    assert report(dataset)["total"] == pytest.approx(
        report(dataset, measure="net_amortized")["total"]
    )


def test_default_measure_falls_back_to_unblended(tmp_path):
    write_parquet(tmp_path / "plain.parquet", [plain_row(5.0)], PLAIN)

    dataset = Dataset(tmp_path)

    assert dataset.default_measure == "unblended"
    assert report(dataset)["measure"] == "unblended"
    assert report(dataset)["total"] == pytest.approx(5.0)


def test_net_cost_is_used_when_present(tmp_path):
    types = {**PLAIN, "line_item_net_unblended_cost": "double"}
    rows = [{**plain_row(10.0), "line_item_net_unblended_cost": 8.0}]
    write_parquet(tmp_path / "net.parquet", rows, types)

    dataset = Dataset(tmp_path)

    assert dataset.measures == ["unblended", "net"]
    assert report(dataset)["total"] == pytest.approx(10.0)
    assert report(dataset, measure="net")["total"] == pytest.approx(8.0)


def test_net_cost_is_not_offered_when_its_column_is_empty(tmp_path):
    types = {**PLAIN, "line_item_net_unblended_cost": "double"}
    write_parquet(tmp_path / "f.parquet", [plain_row(10.0)], types)

    assert Dataset(tmp_path).measures == ["unblended"]


def test_measure_is_picked_for_breakdowns_and_days(tmp_path):
    types = {**PLAIN, "line_item_net_unblended_cost": "double"}
    rows = [
        {**plain_row(10.0, service="AmazonS3"), "line_item_net_unblended_cost": 6.0},
        {**plain_row(10.0, service="AmazonEC2"), "line_item_net_unblended_cost": 4.0},
    ]
    write_parquet(tmp_path / "net.parquet", rows, types)

    dataset = Dataset(tmp_path)
    summary = report(dataset, measure="net")

    assert summary["breakdowns"]["service"] == [
        {"name": "AmazonS3", "cost": 6.0},
        {"name": "AmazonEC2", "cost": 4.0},
    ]
    daily = dataset.query(QuerySpec(measure="net", granularity="day"))["rows"]
    assert sum(row[1] for row in daily) == pytest.approx(10.0)


def test_null_and_empty_dimensions_share_one_none_group(tmp_path):
    types = {**PLAIN, "product_region_code": "varchar", "pricing_term": "varchar"}
    rows = [
        {**plain_row(3.0, service=None), "product_region_code": None, "pricing_term": None},
        {**plain_row(4.0, service=""), "product_region_code": "", "pricing_term": ""},
    ]
    write_parquet(tmp_path / "none.parquet", rows, types)

    dataset = Dataset(tmp_path)
    summary = report(dataset)

    assert summary["line_items"] == 2
    assert summary["total"] == pytest.approx(7.0)
    assert summary["breakdowns"]["service"] == [{"name": "(none)", "cost": pytest.approx(7.0)}]
    assert summary["breakdowns"]["region"] == [{"name": "(none)", "cost": pytest.approx(7.0)}]
    terms = dataset.query(QuerySpec(group_by=("pricing_term",)))["rows"]
    assert len(terms) == 1
    assert terms[0][0] == "(none)" and terms[0][1] == pytest.approx(7.0)


REGIONS = {
    "product_region_code": "varchar",
    "product": "map(varchar, varchar)",
    "product_region": "varchar",
    "product_from_region_code": "varchar",
    "product_to_region_code": "varchar",
}


@pytest.mark.parametrize(
    "values, expected",
    [
        ({"product_region_code": "us-east-1", "product": {"region": "eu-west-1"}}, "us-east-1"),
        ({"product": {"region": "global"}, "product_from_region_code": "us-east-1"}, "global"),
        ({"product_region_code": "", "product_region": "us-west-2"}, "us-west-2"),
        ({"product": {}, "product_from_region_code": "a", "product_to_region_code": "b"}, "a"),
        ({"product_from_region_code": "", "product_to_region_code": "b"}, "b"),
        ({"product": {"product_name": "Tax"}}, "(none)"),
    ],
)
def test_a_blank_region_code_falls_back(tmp_path, values, expected):
    write_parquet(tmp_path / "f.parquet", [{**plain_row(1.0), **values}], {**PLAIN, **REGIONS})

    assert report(Dataset(tmp_path))["breakdowns"]["region"] == [{"name": expected, "cost": 1.0}]


def test_region_works_without_product_region_code(tmp_path):
    types = {**PLAIN, "product_region": "varchar"}
    write_parquet(tmp_path / "f.parquet", [{**plain_row(1.0), "product_region": "us-west-2"}], types)

    dataset = Dataset(tmp_path)

    assert "region" in dataset.has
    assert not any("product_region_code" in w for w in dataset.warnings)


# --- credits and marketplace ----------------------------------------------

TOGGLE_TYPES = {
    "line_item_usage_start_date": "timestamp",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "bill_billing_entity": "varchar",
}


def toggle_row(kind: str, cost: float, entity: str, service: str) -> dict:
    return {
        "line_item_usage_start_date": DAY,
        "line_item_unblended_cost": cost,
        "line_item_product_code": service,
        "line_item_line_item_type": kind,
        "bill_billing_entity": entity,
    }


def toggle_export(tmp_path: Path) -> Path:
    """Two normal rows and two marketplace rows, a usage and a credit each."""
    rows = [
        toggle_row("Usage", 10.0, "AWS", "AmazonS3"),
        toggle_row("Credit", -2.0, "AWS", "AmazonS3"),
        toggle_row("Usage", 3.0, "AWS Marketplace", "AmazonEC2"),
        toggle_row("Credit", -1.0, "AWS Marketplace", "AmazonEC2"),
    ]
    return write_parquet(tmp_path / "toggles.parquet", rows, TOGGLE_TYPES)


def test_credits_and_marketplace_can_be_hidden(tmp_path):
    dataset = Dataset(toggle_export(tmp_path))

    assert report(dataset)["total"] == pytest.approx(10.0)
    assert report(dataset)["line_items"] == 4

    no_credits = report(dataset, show_credits=False)
    assert no_credits["total"] == pytest.approx(13.0)  # drops both the -2 and the -1 credit
    assert no_credits["line_items"] == 2

    no_marketplace = report(dataset, show_marketplace=False)
    assert no_marketplace["total"] == pytest.approx(8.0)  # drops the +3 usage and the -1 credit
    assert no_marketplace["line_items"] == 2
    # The marketplace rows use an ordinary product code, so only the billing entity found them.
    assert no_marketplace["breakdowns"]["service"] == [{"name": "AmazonS3", "cost": 8.0}]

    neither = report(dataset, show_credits=False, show_marketplace=False)
    assert neither["total"] == pytest.approx(10.0)
    assert neither["line_items"] == 1

    for summary, toggles in (
        (report(dataset), {}),
        (no_credits, {"include_credits": False}),
        (no_marketplace, {"include_marketplace": False}),
        (neither, {"include_credits": False, "include_marketplace": False}),
    ):
        days = dataset.query(QuerySpec(granularity="day", **toggles))["rows"]
        assert sum(row[1] for row in days) == pytest.approx(summary["total"])


def test_marketplace_defaults_to_false_without_the_entity_column(tmp_path):
    write_parquet(tmp_path / "plain.parquet", [plain_row(7.0)], PLAIN)

    dataset = Dataset(tmp_path)

    assert report(dataset)["total"] == pytest.approx(7.0)
    assert report(dataset, show_marketplace=False)["total"] == pytest.approx(7.0)


# --- summary cache --------------------------------------------------------


def copy_fixture(tmp_path: Path) -> Path:
    root = tmp_path / "export"
    shutil.copytree(FIXTURE, root)
    return root


def settle(value):
    """Round floats so two runs that add the same rows in a different order compare equal."""
    if isinstance(value, dict):
        return {k: settle(v) for k, v in value.items()}
    if isinstance(value, list):
        return [settle(v) for v in value]
    return round(value, 9) if isinstance(value, float) else value


def test_second_load_comes_from_the_cache(tmp_path):
    root = copy_fixture(tmp_path)

    first = Dataset(root)
    assert first.cached is False
    first_report = report(first)

    second = Dataset(root)
    assert second.cached is True
    assert settle(report(second)) == settle(first_report)
    assert second.meta()["currency"] == first.meta()["currency"]
    assert second.meta()["measures"] == first.meta()["measures"]
    assert second.meta()["files"] == first.meta()["files"]


def test_cache_is_skipped_and_the_key_changes_when_a_file_changes(tmp_path):
    root = copy_fixture(tmp_path)
    assert Dataset(root).cached is False
    assert Dataset(root).cached is True

    source = Path(discover(root)[0][0])
    stat = source.stat()
    os.utime(source, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))

    assert Dataset(root).cached is False


def test_a_corrupt_cache_falls_back_to_the_files(tmp_path):
    root = copy_fixture(tmp_path)
    total = report(Dataset(root))["total"]
    saved = sorted(Path(os.environ["CURVIZ_CACHE_DIR"]).glob("*.duckdb"))
    assert saved, "the first load should have written a cache"
    saved[0].write_bytes(b"this is not a duckdb database")

    recovered = Dataset(root)

    assert recovered.cached is False
    assert report(recovered)["total"] == pytest.approx(total)
    assert Dataset(root).cached is True  # the corrupt file was replaced


def test_an_unwritable_cache_dir_still_loads(tmp_path):
    root = copy_fixture(tmp_path)
    blocked = tmp_path / "blocked"
    blocked.write_text("not a directory", encoding="utf-8")
    os.environ["CURVIZ_CACHE_DIR"] = str(blocked)

    dataset = Dataset(root)

    assert dataset.cached is False
    assert report(dataset)["total"] > 0
    assert any("summary cache" in w for w in dataset.warnings)


def test_only_recent_summaries_are_kept(tmp_path, cache_dir, monkeypatch):
    monkeypatch.setattr(cache, "CACHE_KEEP", 2)
    cache_dir.mkdir()
    mine = cache_dir / "notes.duckdb"  # not a summary, so never touched
    mine.write_text("keep me")
    roots = [copy_fixture(tmp_path / name) for name in ("a", "b", "c")]
    for index, root in enumerate(roots[:2]):
        Dataset(root)
        saved = cache_dir / f"{cache.cache_key(discover(root)[0])}.duckdb"
        os.utime(saved, (1000 + index, 1000 + index))
    assert Dataset(roots[0]).cached is True  # used again, so `b` is now the oldest
    Dataset(roots[2])
    assert mine.is_file()
    assert len(list(cache_dir.iterdir())) == 3
    assert Dataset(roots[0]).cached is True
    assert Dataset(roots[1]).cached is False


def test_parallel_queries_match_sequential_ones():
    dataset = Dataset(FIXTURE)
    specs = [
        QuerySpec(group_by=(key,), granularity=granularity, top_n=3)
        for key in ("service", "account", "region", "usage_type")
        for granularity in ("none", "day", "month")
    ] * 3
    expected = [dataset.query(spec) for spec in specs]
    fresh = Dataset(FIXTURE)
    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(fresh.query, specs))
    for got, want in zip(results, expected):
        assert got["ranking"] == want["ranking"]
        assert got["total"]["cost"] == pytest.approx(want["total"]["cost"])
        assert [row[:-3] for row in got["rows"]] == [row[:-3] for row in want["rows"]]


def test_no_cache_option_always_reads_the_files(tmp_path):
    root = copy_fixture(tmp_path)
    assert Dataset(root, cache=True).cached is False
    assert Dataset(root, cache=True).cached is True
    assert Dataset(root, cache=False).cached is False


# --- server ---------------------------------------------------------------


def test_server_rejects_an_unknown_measure():
    with serving(Dataset(FIXTURE)) as client:

        def status(**spec) -> int:
            return client.get("/api/query", {"spec": json.dumps(spec)}, headers=client.auth)[0]

        assert status() == 200
        assert status(measure="amortized") == 200
        assert status(measure="net_amortized") == 200
        assert status(measure="bogus") == 400


def test_server_passes_the_credits_and_marketplace_toggles(tmp_path):
    with serving(Dataset(toggle_export(tmp_path))) as client:

        def total(**spec) -> dict:
            return client.json("/api/query", {"spec": json.dumps(spec)})["total"]

        assert total()["cost"] == pytest.approx(10.0)
        assert total(include_credits=False)["cost"] == pytest.approx(13.0)
        assert total(include_marketplace=False)["cost"] == pytest.approx(8.0)
        neither = total(include_credits=False, include_marketplace=False)
        assert neither["cost"] == pytest.approx(10.0)
        assert neither["line_items"] == 1


# --- input formats, layouts and error messages ----------------------------------------


@pytest.mark.parametrize("codec", ["snappy", "gzip", "zstd", "lz4", "brotli", "uncompressed"])
def test_every_parquet_codec_loads(tmp_path, codec):
    plain = write_parquet(tmp_path / "plain.parquet", [plain_row(12.5)], PLAIN)
    target = tmp_path / "export" / "f.parquet"
    target.parent.mkdir()
    duckdb.execute(
        f"copy (select * from read_parquet('{plain}')) to '{target}' (format parquet, compression {codec})"
    )
    assert report(Dataset(tmp_path / "export", cache=False))["total"] == pytest.approx(12.5)


def test_a_folder_of_folders_is_searched(tmp_path):
    write_parquet(tmp_path / "a" / "b" / "c" / "one.parquet", [plain_row(1.0)], PLAIN)
    write_parquet(tmp_path / "a" / "two.parquet", [plain_row(2.0)], PLAIN)
    assert report(Dataset(tmp_path, cache=False))["total"] == pytest.approx(3.0)


@pytest.mark.parametrize("url", ["gs://my-bucket/cur/export", "https://example.com/x.parquet"])
def test_a_remote_path_says_to_download_first(url):
    with pytest.raises(LoadError, match="curviz reads local files and s3:// URLs only") as error:
        discover(Path(url))
    assert url in str(error.value)


def test_a_corrupt_file_is_named(tmp_path):
    tiny_export(tmp_path)
    bad = tmp_path / "data" / "BILLING_PERIOD=2026-10" / "f-00002.parquet"
    bad.write_bytes(b"not parquet" * 10)
    with pytest.raises(LoadError) as error:
        Dataset(tmp_path, cache=False)
    message = str(error.value)
    assert "f-00002.parquet is not readable Parquet" in message
    assert "incomplete download" in message
    assert "LINE" not in message


def test_an_empty_file_is_named(tmp_path):
    (tmp_path / "f.parquet").write_bytes(b"")
    with pytest.raises(LoadError, match="f.parquet is not readable Parquet"):
        Dataset(tmp_path, cache=False)


def test_a_non_cur_file_among_good_ones_is_an_error(tmp_path):
    tiny_export(tmp_path)
    write_parquet(tmp_path / "data" / "BILLING_PERIOD=2026-10" / "other.parquet", [{"a": 1}], {"a": "integer"})
    with pytest.raises(LoadError, match=r"1 of 2 files are not CUR data, such as .*other\.parquet"):
        Dataset(tmp_path, cache=False)


def test_a_folder_of_non_cur_parquet_is_an_error(tmp_path):
    write_parquet(tmp_path / "x.parquet", [{"a": 1}], {"a": "integer"})
    with pytest.raises(LoadError, match="not a CUR 2.0 export: the files have no line_item_usage_start_date"):
        Dataset(tmp_path, cache=False)


def test_a_required_column_of_the_wrong_type_is_named(tmp_path):
    types = dict(PLAIN, line_item_unblended_cost="varchar")
    write_parquet(tmp_path / "f.parquet", [dict(plain_row(1.0), line_item_unblended_cost="1.0")], types)
    with pytest.raises(LoadError, match="line_item_unblended_cost must be number, but f.parquet stores it as VARCHAR"):
        Dataset(tmp_path, cache=False)


def test_files_that_disagree_on_a_column_type_are_named(tmp_path):
    write_parquet(tmp_path / "a.parquet", [dict(plain_row(1.0), line_item_usage_type="Box")], dict(PLAIN, line_item_usage_type="varchar"))
    write_parquet(tmp_path / "b.parquet", [dict(plain_row(1.0), line_item_usage_type=3)], dict(PLAIN, line_item_usage_type="integer"))
    with pytest.raises(LoadError) as error:
        Dataset(tmp_path, cache=False)
    message = str(error.value)
    assert "disagree on the type of line_item_usage_type" in message
    assert "number in b.parquet" in message and "text in a.parquet" in message


def test_compatible_number_types_across_files_load(tmp_path):
    write_parquet(tmp_path / "a.parquet", [plain_row(1.0)], PLAIN)
    write_parquet(tmp_path / "b.parquet", [dict(plain_row(0), line_item_unblended_cost=2)], dict(PLAIN, line_item_unblended_cost="integer"))
    assert report(Dataset(tmp_path, cache=False))["total"] == pytest.approx(3.0)


@pytest.mark.parametrize("name", ["cur-00001.csv.gz", "cur-00001.csv"])
def test_a_csv_export_says_parquet_only(tmp_path, name):
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / name).write_bytes(b"x")
    with pytest.raises(LoadError, match=f"1 CSV file \\(such as {name}\\); curviz reads Parquet only"):
        discover(tmp_path)


def test_legacy_csv_headers_are_explained(tmp_path):
    types = {'"lineItem/UsageStartDate"': "timestamp", '"lineItem/UnblendedCost"': "double"}
    db = duckdb.connect()
    db.execute(f"create table t ({', '.join(f'{c} {t}' for c, t in types.items())})")
    db.execute(f"copy t to '{tmp_path / 'f.parquet'}' (format parquet)")
    with pytest.raises(LoadError, match="legacy CUR CSV column names"):
        Dataset(tmp_path, cache=False)


def test_legacy_flat_tags_warn(tmp_path):
    types = dict(PLAIN, resource_tags_user_team="varchar")
    write_parquet(tmp_path / "year=2026" / "month=10" / "f.parquet", [dict(plain_row(4.0), resource_tags_user_team="core")], types)
    dataset = Dataset(tmp_path, cache=False)
    assert report(dataset)["total"] == pytest.approx(4.0)
    assert any("legacy CUR export" in w for w in dataset.warnings)


@pytest.mark.parametrize("stamp", ["timestamp", "timestamptz"])
@pytest.mark.parametrize(
    "used, counted",
    [
        (dt.datetime(2026, 11, 15), dt.date(2026, 10, 31)),
        (dt.datetime(2026, 9, 20), dt.date(2026, 10, 1)),
        (dt.datetime(2026, 10, 31, 23), dt.date(2026, 10, 31)),
    ],
)
def test_a_line_counts_inside_its_billing_period(tmp_path, stamp, used, counted):
    def utc(day):
        return day.replace(tzinfo=dt.timezone.utc) if stamp == "timestamptz" else day

    types = {
        **PLAIN,
        "line_item_usage_start_date": stamp,
        "bill_billing_period_start_date": stamp,
        "bill_billing_period_end_date": stamp,
    }
    row = {
        **plain_row(1.0),
        "line_item_usage_start_date": utc(used),
        "bill_billing_period_start_date": utc(dt.datetime(2026, 10, 1)),
        "bill_billing_period_end_date": utc(dt.datetime(2026, 11, 1)),
    }
    blank = {**row, "bill_billing_period_start_date": None, "bill_billing_period_end_date": None}
    write_parquet(tmp_path / "f.parquet", [row, blank], types)

    days = Dataset(tmp_path)._rows("select day from daily")

    assert sorted(days) == sorted({(counted,), (used.date(),)})


def test_zero_rows_warn(tmp_path):
    write_parquet(tmp_path / "f.parquet", [], PLAIN)
    dataset = Dataset(tmp_path, cache=False)
    assert any("no line items" in w for w in dataset.warnings)


def test_two_exports_in_one_folder_are_an_error(tmp_path):
    tiny_export(tmp_path / "export-a")
    tiny_export(tmp_path / "export-b")
    with pytest.raises(LoadError, match=r"holds 2 exports \(export-a, export-b\)"):
        discover(tmp_path)


def test_two_legacy_exports_in_one_folder_are_an_error(tmp_path):
    write_parquet(tmp_path / "a" / "year=2026" / "month=10" / "f.parquet", [plain_row(1.0)], PLAIN)
    write_parquet(tmp_path / "b" / "year=2026" / "month=10" / "f.parquet", [plain_row(1.0)], PLAIN)
    with pytest.raises(LoadError, match="holds 2 exports"):
        discover(tmp_path)


def test_one_export_with_report_versions_is_not_two(tmp_path):
    root = tmp_path / "export"
    write_parquet(root / "data" / "BILLING_PERIOD=2026-10" / "20261002T000000Z-a" / "f.parquet", [plain_row(1.0)], PLAIN)
    write_parquet(root / "data" / "BILLING_PERIOD=2026-11" / "20261102T000000Z-b" / "f.parquet", [plain_row(1.0)], PLAIN)
    files, _ = discover(tmp_path)
    assert len(files) == 2


def test_pointing_inside_a_partition_folder_loads(tmp_path):
    write_parquet(tmp_path / "year=2026" / "month=10" / "f.parquet", [plain_row(1.0)], PLAIN)
    files, _ = discover(tmp_path / "year=2026")
    assert len(files) == 1


def test_a_single_csv_file_says_parquet_only(tmp_path):
    (tmp_path / "cur.csv.gz").write_bytes(b"x")
    with pytest.raises(LoadError, match="cur.csv.gz is a CSV file; curviz reads Parquet only"):
        discover(tmp_path / "cur.csv.gz")


def test_pointing_at_the_data_folder_loads(tmp_path):
    tiny_export(tmp_path)
    files, _ = discover(tmp_path / "data")
    assert len(files) == 1


def test_the_legacy_warning_survives_the_cache(tmp_path, monkeypatch):
    monkeypatch.setenv("CURVIZ_CACHE_DIR", str(tmp_path / "cache"))
    root = tmp_path / "legacy"
    types = dict(PLAIN, resource_tags_user_team="varchar")
    write_parquet(root / "year=2026" / "month=10" / "f.parquet", [plain_row(4.0)], types)
    assert Dataset(root).cached is False
    second = Dataset(root)
    assert second.cached is True
    assert any("legacy CUR export" in w for w in second.warnings)


def test_a_folder_above_one_export_with_a_manifest_loads(tmp_path):
    root = tmp_path / "synced" / "my-export"
    tiny_export(root, cost=7.0)
    write_manifest(root, "v1", ["s3://bucket/cur/my-export/data/BILLING_PERIOD=2026-10/f-00001.parquet"])
    assert report(Dataset(tmp_path / "synced", cache=False))["total"] == pytest.approx(7.0)


def test_a_month_without_a_manifest_is_named(tmp_path):
    tiny_export(tmp_path)
    write_parquet(tmp_path / "data" / "BILLING_PERIOD=2026-11" / "f-00001.parquet", [plain_row(1.0)], PLAIN)
    write_manifest(tmp_path, "v1", ["s3://b/p/data/BILLING_PERIOD=2026-10/f-00001.parquet"])
    _, warnings = discover(tmp_path)
    assert any("No manifest for BILLING_PERIOD=2026-11" in w for w in warnings)
