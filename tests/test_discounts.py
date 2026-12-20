"""The cost waterfall of plan chunk 6.2, checked against a hand-computed table."""

import datetime as dt
import json

import pytest

from curviz.data import Dataset
from curviz.discounts import waterfall
from curviz.query import Filter, QuerySpec
from helpers import serving, write_export
from test_commitments import SP1, TYPES, row

NET_TYPES = {
    **TYPES,
    "line_item_net_unblended_cost": "double",
    "savings_plan_net_savings_plan_effective_cost": "double",
}

# Every line below is worked out in `test_the_waterfall_is_hand_computed`.
ROWS = [
    row("2026-07-01", "AmazonEC2", "Usage", family="Compute Instance", term="OnDemand",
        cost=100.0, od=100.0, line_item_net_unblended_cost=95.0),
    # A negotiated rate: public on-demand 50, billed 40.
    row("2026-07-01", "AmazonS3", "Usage", family="Storage", term="OnDemand",
        cost=40.0, od=50.0, line_item_net_unblended_cost=40.0),
    # No public price (a Marketplace-style line): counts at its own cost, so no discount.
    row("2026-07-02", "AmazonX", "Usage", cost=20.0, od=None, line_item_net_unblended_cost=20.0),
    row("2026-07-01", "AmazonEC2", "SavingsPlanCoveredUsage", family="Compute Instance",
        od=60.0, savings_plan_savings_plan_a_r_n=SP1,
        savings_plan_savings_plan_effective_cost=40.0,
        savings_plan_net_savings_plan_effective_cost=35.0),
    row("2026-07-01", "ComputeSavingsPlans", "SavingsPlanRecurringFee",
        savings_plan_savings_plan_a_r_n=SP1, savings_plan_total_commitment_to_date=80.0,
        savings_plan_used_commitment=60.0),
    # Not in net amortized cost at all: the negation, the upfront fee and the discount line.
    row("2026-07-01", "AmazonEC2", "SavingsPlanNegation", cost=-60.0,
        savings_plan_savings_plan_a_r_n=SP1),
    row("2026-07-01", "ComputeSavingsPlans", "SavingsPlanUpfrontFee", cost=999.0,
        savings_plan_savings_plan_a_r_n=SP1),
    row("2026-07-03", "AmazonEC2", "EdpDiscount", cost=-5.0, line_item_net_unblended_cost=-5.0),
    row("2026-07-03", "AmazonEC2", "Credit", cost=-10.0, line_item_net_unblended_cost=-10.0),
    row("2026-07-03", "AmazonEC2", "Refund", cost=-3.0, line_item_net_unblended_cost=-3.0),
    row("2026-07-03", "AmazonEC2", "Tax", cost=7.0, line_item_net_unblended_cost=7.0),
    row("2026-07-03", "AWSSupport", "Fee", cost=12.0, line_item_net_unblended_cost=12.0),
]


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    return Dataset(write_export(tmp_path_factory.mktemp("d"), ROWS, NET_TYPES), cache=False)


def values(result):
    return {step["id"]: step["value"] for step in result["steps"]}


def disc(dataset, **spec):
    return dataset.discounts(QuerySpec(**spec))


def check_adds_up(result):
    steps = result["steps"]
    assert steps[0]["id"] == "on_demand" and steps[-1]["id"] == "net_amortized"
    assert sum(s["value"] for s in steps[:-1]) == pytest.approx(steps[-1]["value"])
    assert result["net_amortized"] == pytest.approx(steps[-1]["value"])


# --- the pure arithmetic -----------------------------------------------------


def line(charge_type, on_demand=0.0, amortized=0.0, net=0.0):
    return {"charge_type": charge_type, "on_demand": on_demand, "amortized": amortized,
            "net_amortized": net}


def test_every_step_has_its_own_formula():
    result = waterfall([
        line("Usage", on_demand=170.0, amortized=160.0, net=155.0),
        line("SavingsPlanCoveredUsage", on_demand=60.0, amortized=40.0, net=35.0),
        line("RIFee", amortized=9.0, net=8.0),
        line("EdpDiscount", amortized=-5.0, net=-4.0),
        line("Credit", amortized=-10.0, net=-10.0),
        line("Refund", amortized=-3.0, net=-3.0),
        line("Tax", amortized=7.0, net=7.0),
    ])
    assert values(result) == {
        "on_demand": 230.0,
        "commitment_savings": -20.0,       # 40 - 60
        "unused_commitment": 9.0,
        "discounts": -15.0 - 5.0 - 1.0 - 4.0,  # usage -15, covered -5, fee -1, discount line -4
        "credits": -10.0,
        "refunds": -3.0,
        "tax": 7.0,
        "net_amortized": 155.0 + 35.0 + 8.0 - 4.0 - 10.0 - 3.0 + 7.0,
    }
    assert "other" not in values(result)
    check_adds_up(result)


def test_an_unlisted_charge_type_becomes_the_other_step():
    result = waterfall([line("Usage", on_demand=10.0, net=10.0), line("Fee", amortized=4.0, net=4.0)])
    assert values(result)["other"] == 4.0
    assert [s["id"] for s in result["steps"]][-2:] == ["other", "net_amortized"]
    check_adds_up(result)


def test_an_empty_selection_is_all_zeros():
    result = waterfall([])
    assert set(values(result).values()) == {0.0}
    check_adds_up(result)


# --- the dataset ---------------------------------------------------------------


def test_the_waterfall_is_hand_computed(dataset):
    result = disc(dataset)
    # Public on-demand: 100 + 50 + 20 (no public price, own cost) + 60 covered = 230.
    # Net amortized: 95 + 40 + 20 + 35 covered + 20 unused (80 - 60) - 10 - 3 + 7 + 12 fee = 216.
    assert values(result) == pytest.approx({
        "on_demand": 230.0,
        "commitment_savings": -20.0,  # covered effective 40 - on-demand 60
        "unused_commitment": 20.0,    # 80 committed - 60 used
        "discounts": -20.0,           # usage 155 - 170, covered net 35 - 40
        "credits": -10.0,
        "refunds": -3.0,
        "tax": 7.0,
        "other": 12.0,                # the support Fee
        "net_amortized": 216.0,
    })
    check_adds_up(result)
    assert result["net_amortized"] == pytest.approx(
        dataset.query(QuerySpec(measure="net_amortized"))["total"]["cost"]
    )


def test_savings_match_the_commitment_summary(dataset):
    summary = dataset.commitments(QuerySpec())["total"]
    result = values(disc(dataset))
    assert result["commitment_savings"] == pytest.approx(-summary["savings"])
    assert result["unused_commitment"] == pytest.approx(summary["unused_cost"])


def test_by_charge_type_rows_carry_the_three_figures(dataset):
    rows = {r["charge_type"]: r for r in disc(dataset)["by_charge_type"]}
    assert rows["Usage"] == {"charge_type": "Usage", "on_demand": 170.0, "amortized": 160.0,
                             "net_amortized": 155.0}
    assert rows["EdpDiscount"]["net_amortized"] == 0.0  # folded into the usage lines' net cost
    assert rows["Tax"]["on_demand"] == 0.0


def test_filters_dates_and_toggles_apply(dataset):
    s3 = disc(dataset, filters=(Filter("service", "in", ("AmazonS3",)),))
    assert values(s3) == pytest.approx({
        "on_demand": 50.0, "commitment_savings": 0.0, "unused_commitment": 0.0,
        "discounts": -10.0, "credits": 0.0, "refunds": 0.0, "tax": 0.0, "net_amortized": 40.0,
    })
    assert values(disc(dataset, start=dt.date(2026, 7, 3)))["on_demand"] == 0.0
    assert values(disc(dataset, include_credits=False))["credits"] == 0.0
    check_adds_up(disc(dataset, include_credits=False))
    assert disc(dataset, start=dt.date(2026, 7, 3))["start"] == "2026-07-03"


def test_a_range_outside_the_data_is_empty_not_an_error(dataset):
    result = disc(dataset, start=dt.date(2030, 1, 1), end=dt.date(2030, 1, 2))
    assert result["by_charge_type"] == [] and result["net_amortized"] == 0
    check_adds_up(result)


def test_without_public_on_demand_cost_there_is_no_waterfall(tmp_path):
    types = {k: v for k, v in NET_TYPES.items() if k != "pricing_public_on_demand_cost"}
    rows = [{k: v for k, v in r.items() if k != "pricing_public_on_demand_cost"} for r in ROWS]
    dataset = Dataset(write_export(tmp_path / "n", rows, types))
    with pytest.raises(ValueError, match="pricing_public_on_demand_cost"):
        disc(dataset)


def test_without_a_charge_type_there_is_no_waterfall(tmp_path):
    types = {k: v for k, v in NET_TYPES.items() if k != "line_item_line_item_type"}
    rows = [{k: v for k, v in r.items() if k != "line_item_line_item_type"} for r in ROWS]
    dataset = Dataset(write_export(tmp_path / "t", rows, types))
    with pytest.raises(ValueError, match="net amortized"):
        disc(dataset)


def test_endpoint(dataset):
    with serving(dataset) as client:
        params = {"spec": json.dumps({"measure": "unblended"})}
        assert client.get("/api/discounts", params)[0] == 403
        body = client.json("/api/discounts", params)
        assert body["net_amortized"] == pytest.approx(216.0)
        assert client.get("/api/discounts", None, headers=client.auth)[0] == 400


# --- the demo export -----------------------------------------------------------


def test_demo_waterfall_adds_up(demo_dataset):
    for spec in (QuerySpec(), QuerySpec(include_credits=False),
                 QuerySpec(filters=(Filter("service", "in", ("AmazonEC2",)),))):
        result = demo_dataset.discounts(spec)
        check_adds_up(result)
        assert result["net_amortized"] == pytest.approx(
            demo_dataset.query(QuerySpec(**{**spec.__dict__, "measure": "net_amortized"}))["total"]["cost"]
        )
    steps = values(demo_dataset.discounts(QuerySpec()))
    print("demo waterfall:", {k: round(v) for k, v in steps.items()})
    assert steps["on_demand"] > steps["net_amortized"] > 0
    assert steps["commitment_savings"] < 0
