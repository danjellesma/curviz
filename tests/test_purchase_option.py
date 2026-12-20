"""The derived `purchase_option` dimension: classification, queries and availability."""

import datetime as dt

import pytest

from curviz.data import Dataset
from curviz.query import Filter, QuerySpec
from helpers import write_export

TYPES = {
    "line_item_usage_start_date": "timestamp with time zone",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "line_item_usage_type": "varchar",
}


def row(day, charge_type, usage_type, cost):
    return {
        "line_item_usage_start_date": dt.datetime.fromisoformat(f"{day}T12:00:00+00:00"),
        "line_item_unblended_cost": cost,
        "line_item_product_code": "AmazonEC2",
        "line_item_line_item_type": charge_type,
        "line_item_usage_type": usage_type,
    }


ROWS = [
    row("2026-07-01", "Usage", "BoxUsage:m5.large", 10.0),
    row("2026-07-01", "Usage", "EBS:VolumeUsage.gp3.SpotUsage", 2.0),
    row("2026-07-01", "DiscountedUsage", "BoxUsage:m5.large", 30.0),
    row("2026-07-01", "SavingsPlanCoveredUsage", "BoxUsage:m5.large", 40.0),
    row("2026-07-01", "SavingsPlanNegation", "BoxUsage:m5.large", -5.0),
    row("2026-07-01", "Tax", "Tax", 1.0),
    row("2026-07-01", "Credit", "Credit", -2.0),
    row("2026-07-01", "Refund", "Refund", -3.0),
    row("2026-07-01", "Fee", "Fee", 4.0),
    row("2026-07-01", "RIFee", "RIFee", 5.0),
    row("2026-07-01", "SavingsPlanRecurringFee", "SavingsPlanRecurringFee", 6.0),
    row("2026-07-01", "UnknownType", "Whatever", 7.0),
]
EXPECTED = {
    "On-Demand": 10.0,
    "Spot": 2.0,
    "Reserved": 35.0,
    "Savings Plan": 41.0,
    "Other": 7.0,
}


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    return Dataset(write_export(tmp_path_factory.mktemp("export"), ROWS, TYPES), cache=False)


def test_classification_of_each_charge_type(dataset):
    result = dataset.query(QuerySpec(measure="unblended", group_by=("purchase_option",)))

    assert result["columns"] == ["purchase_option", "cost", "usage_amount", "line_items"]
    assert {row[0]: row[1] for row in result["rows"]} == pytest.approx(EXPECTED)


def test_purchase_option_filters_and_values(dataset):
    spot = dataset.query(
        QuerySpec(
            measure="unblended",
            filters=(Filter("purchase_option", "in", ("Spot",)),),
        )
    )
    assert spot["total"]["cost"] == pytest.approx(2.0)

    values = dataset.values("purchase_option", measure="unblended")
    assert {item["value"]: item["cost"] for item in values["values"]} == pytest.approx(EXPECTED)


def test_purchase_option_is_in_meta_when_charge_type_is_present(dataset):
    meta = dataset.meta()
    assert "purchase_option" in meta["has"]
    dimensions = {d["key"]: d for d in meta["dimensions"]}
    assert dimensions["purchase_option"]["label"] == "Purchase option"
    assert dimensions["purchase_option"]["count"] == len(EXPECTED)


def test_purchase_option_is_unavailable_without_charge_type(tmp_path):
    columns = {k: v for k, v in TYPES.items() if k != "line_item_line_item_type"}
    rows = [{k: v for k, v in r.items() if k != "line_item_line_item_type"} for r in ROWS]
    dataset = Dataset(write_export(tmp_path / "no-charge-type", rows, columns))

    assert "purchase_option" not in dataset.has
    assert "purchase_option" not in {d["key"] for d in dataset.meta()["dimensions"]}
    with pytest.raises(ValueError, match="purchase_option is not in this export"):
        dataset.query(QuerySpec(group_by=("purchase_option",)))
    with pytest.raises(ValueError, match="purchase_option is not in this export"):
        dataset.values("purchase_option")


def test_demo_ec2_splits_by_purchase_option(demo_dataset):
    result = demo_dataset.query(
        QuerySpec(
            measure="unblended",
            group_by=("purchase_option",),
            filters=(Filter("service", "in", ("AmazonEC2",)),),
        )
    )

    costs = {row[0]: row[1] for row in result["rows"]}
    assert {"On-Demand", "Reserved", "Savings Plan"} <= set(costs)
    assert all(costs[name] > 0 for name in ("On-Demand", "Reserved", "Savings Plan"))
    assert sum(costs.values()) == pytest.approx(result["total"]["cost"])
