"""The commitment summary of plan chunk 6.1, checked against hand-computed tables."""

import datetime as dt
import json

import pytest

from curviz.cache import CACHE_VERSION
from curviz.data import Dataset
from curviz.query import Filter, QuerySpec
from helpers import serving, write_export

TYPES = {
    "line_item_usage_start_date": "timestamp with time zone",
    "line_item_usage_end_date": "timestamp with time zone",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "line_item_usage_account_id": "varchar",
    "line_item_usage_type": "varchar",
    "product_region_code": "varchar",
    "product_product_family": "varchar",
    "pricing_term": "varchar",
    "pricing_public_on_demand_cost": "double",
    "savings_plan_savings_plan_a_r_n": "varchar",
    "savings_plan_savings_plan_effective_cost": "double",
    "savings_plan_total_commitment_to_date": "double",
    "savings_plan_used_commitment": "double",
    "savings_plan_purchase_term": "varchar",
    "savings_plan_offering_type": "varchar",
    "reservation_reservation_a_r_n": "varchar",
    "reservation_effective_cost": "double",
    "reservation_unused_amortized_upfront_fee_for_billing_period": "double",
    "reservation_unused_recurring_fee": "double",
    "reservation_start_time": "varchar",
    "reservation_end_time": "varchar",
}

SP1 = "arn:aws:savingsplans::111111111111:savingsplan/sp1"
RI1 = "arn:aws:rds:us-east-1:111111111111:reserved-instances/ri1"
A, B = "111111111111", "222222222222"


def row(day, service, kind, account=A, family=None, term=None, cost=0.0, od=None,
        end=None, **extra):
    start = dt.datetime.fromisoformat(f"{day}T00:00:00+00:00")
    stop = dt.datetime.fromisoformat(f"{end}T00:00:00+00:00") if end else start + dt.timedelta(days=1)
    return {
        "line_item_usage_start_date": start,
        "line_item_usage_end_date": stop,
        "line_item_unblended_cost": cost,
        "line_item_product_code": service,
        "line_item_line_item_type": kind,
        "line_item_usage_account_id": account,
        "line_item_usage_type": "u",
        "product_region_code": "us-east-1",
        "product_product_family": family,
        "pricing_term": term,
        "pricing_public_on_demand_cost": od,
        **extra,
    }


ROWS = [
    # On-demand usage: 100 is eligible (EC2 / Compute Instance is covered below), the data
    # transfer has another product family and S3 is never covered by anything.
    row("2026-07-01", "AmazonEC2", "Usage", family="Compute Instance", term="OnDemand",
        cost=100.0, od=100.0),
    row("2026-07-01", "AmazonEC2", "Usage", family="Data Transfer", term="OnDemand",
        cost=50.0, od=50.0),
    row("2026-07-01", "AmazonS3", "Usage", family="Storage", term="OnDemand",
        cost=30.0, od=30.0),
    row("2026-07-02", "AmazonRDS", "Usage", family="Database Instance", term="OnDemand",
        cost=70.0, od=70.0),
    # Savings Plan: covered usage 40 + 20 = 60 used; the fee says 80 committed, 60 used.
    row("2026-07-01", "AmazonEC2", "SavingsPlanCoveredUsage", family="Compute Instance",
        od=60.0, savings_plan_savings_plan_a_r_n=SP1,
        savings_plan_savings_plan_effective_cost=40.0,
        savings_plan_purchase_term="1yr", savings_plan_offering_type="ComputeSavingsPlans"),
    row("2026-07-02", "AmazonEC2", "SavingsPlanCoveredUsage", account=B,
        family="Compute Instance", od=30.0, savings_plan_savings_plan_a_r_n=SP1,
        savings_plan_savings_plan_effective_cost=20.0,
        savings_plan_purchase_term="1yr", savings_plan_offering_type="ComputeSavingsPlans"),
    row("2026-07-01", "ComputeSavingsPlans", "SavingsPlanRecurringFee",
        savings_plan_savings_plan_a_r_n=SP1, savings_plan_total_commitment_to_date=80.0,
        savings_plan_used_commitment=60.0, savings_plan_purchase_term="1yr",
        savings_plan_offering_type="ComputeSavingsPlans"),
    # Lines that are not commitment rows: the negation and the upfront fee.
    row("2026-07-01", "AmazonEC2", "SavingsPlanNegation", cost=-60.0,
        savings_plan_savings_plan_a_r_n=SP1),
    row("2026-07-01", "ComputeSavingsPlans", "SavingsPlanUpfrontFee", cost=999.0,
        savings_plan_savings_plan_a_r_n=SP1),
    # Reservation: 30 used on 2 July; a monthly RIFee whose unused 3.1 + 6.2 = 9.3 is
    # spread over the 31 days of July (0.3 a day).
    row("2026-07-02", "AmazonRDS", "DiscountedUsage", family="Database Instance", od=50.0,
        reservation_reservation_a_r_n=RI1, reservation_effective_cost=30.0,
        reservation_start_time="2026-01-01T00:00:00Z",
        reservation_end_time="2027-01-01T00:00:00Z"),
    row("2026-07-01", "AmazonRDS", "RIFee", end="2026-08-01", cost=500.0,
        reservation_reservation_a_r_n=RI1,
        reservation_unused_amortized_upfront_fee_for_billing_period=3.1,
        reservation_unused_recurring_fee=6.2,
        reservation_start_time="2026-01-01T00:00:00Z",
        reservation_end_time="2027-01-01T00:00:00Z"),
]


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    return Dataset(write_export(tmp_path_factory.mktemp("c"), ROWS, TYPES), cache=False)


def commit(dataset, **spec):
    return dataset.commitments(QuerySpec(**spec))


def kind(result, name):
    return next(k for k in result["by_kind"] if k["kind"] == name)


# --- the table -------------------------------------------------------------


def test_negation_and_upfront_fee_are_not_commitment_rows(dataset):
    rows = dataset._rows("select count(*) from commitment_daily where kind = 'savings_plan'")
    # covered 07-01, covered 07-02, one recurring fee: three rows.
    assert rows == [(3,)]


def test_monthly_fee_is_spread_over_its_days(dataset):
    days, unused = dataset._rows(
        "select count(*), sum(unused_cost) from commitment_daily "
        "where kind = 'reservation' and is_fee"
    )[0]
    assert days == 31
    assert unused == pytest.approx(9.3)


@pytest.mark.parametrize(
    "start, end, days",
    [
        ("2026-07-01T00:00:00", "2026-07-31T23:59:59", 31),
        ("2026-07-01T00:00:00", "2026-08-01T00:00:00", 31),
        ("2026-07-10T09:30:00", "2026-07-31T23:59:59", 22),
        ("2026-07-01T23:00:00", "2026-07-02T00:00:00", 1),
    ],
)
def test_a_fee_covers_every_day_it_touches(tmp_path, start, end, days):
    fee = {
        **row("2026-07-01", "AmazonRDS", "RIFee", reservation_reservation_a_r_n=RI1,
              reservation_unused_recurring_fee=31.0),
        "line_item_usage_start_date": dt.datetime.fromisoformat(f"{start}+00:00"),
        "line_item_usage_end_date": dt.datetime.fromisoformat(f"{end}+00:00"),
    }
    dataset = Dataset(write_export(tmp_path, [fee], TYPES), cache=False)
    found, unused = dataset._rows("select count(*), sum(unused_cost) from commitment_daily")[0]
    assert found == days
    assert unused == pytest.approx(31.0)


# --- one test per formula --------------------------------------------------


def test_savings_plan_utilization_is_used_over_used_plus_unused(dataset):
    sp = kind(commit(dataset), "savings_plan")
    assert sp["effective_cost"] == pytest.approx(60.0)  # 40 + 20 covered effective cost
    assert sp["unused_cost"] == pytest.approx(20.0)  # total commitment 80 - used 60
    assert sp["commitment"] == pytest.approx(80.0)
    assert sp["utilization"] == pytest.approx(0.75)


def test_reservation_utilization_uses_effective_and_unused_fees(dataset):
    ri = kind(commit(dataset), "reservation")
    assert ri["effective_cost"] == pytest.approx(30.0)
    assert ri["unused_cost"] == pytest.approx(9.3)  # 3.1 upfront + 6.2 recurring
    assert ri["commitment"] == pytest.approx(39.3)
    assert ri["utilization"] == pytest.approx(30.0 / 39.3)


def test_overall_utilization_adds_the_kinds_up(dataset):
    total = commit(dataset)["total"]
    assert total["effective_cost"] == pytest.approx(90.0)
    assert total["commitment"] == pytest.approx(119.3)
    assert total["utilization"] == pytest.approx(90.0 / 119.3)


def test_savings_is_on_demand_equivalent_minus_effective_cost(dataset):
    result = commit(dataset)
    sp, ri = kind(result, "savings_plan"), kind(result, "reservation")
    assert sp["covered_on_demand_cost"] == pytest.approx(90.0)
    assert sp["savings"] == pytest.approx(30.0)  # 90 - 60
    assert sp["net_savings"] == pytest.approx(10.0)  # 30 - 20 unused
    assert ri["savings"] == pytest.approx(20.0)  # 50 - 30
    assert ri["net_savings"] == pytest.approx(20.0 - 9.3)
    assert result["total"]["savings"] == pytest.approx(50.0)


def test_coverage_is_covered_over_covered_plus_eligible_on_demand(dataset):
    result = commit(dataset)
    sp, ri = kind(result, "savings_plan"), kind(result, "reservation")
    # SP: EC2 / Compute Instance on-demand usage is 100 (data transfer is another family).
    assert sp["eligible_on_demand_cost"] == pytest.approx(100.0)
    assert sp["coverage"] == pytest.approx(90.0 / 190.0)
    assert ri["eligible_on_demand_cost"] == pytest.approx(70.0)
    assert ri["coverage"] == pytest.approx(50.0 / 120.0)
    assert result["total"]["coverage"] == pytest.approx(140.0 / 310.0)


def test_coverage_by_service_skips_services_nothing_covers(dataset):
    by_service = {r["service"]: r for r in commit(dataset)["coverage_by_service"]}
    assert set(by_service) == {"AmazonEC2", "AmazonRDS"}  # not S3, not the SP product code
    assert by_service["AmazonEC2"]["covered_on_demand_cost"] == pytest.approx(90.0)
    assert by_service["AmazonEC2"]["eligible_on_demand_cost"] == pytest.approx(100.0)
    assert by_service["AmazonEC2"]["coverage"] == pytest.approx(90.0 / 190.0)
    assert by_service["AmazonRDS"]["coverage"] == pytest.approx(50.0 / 120.0)


def test_per_arn_rows_carry_term_and_utilization(dataset):
    rows = {r["arn"]: r for r in commit(dataset)["commitments"]}
    assert set(rows) == {SP1, RI1}
    assert rows[SP1]["kind"] == "savings_plan"
    assert rows[SP1]["term"] == "1yr"
    assert rows[SP1]["offering"] == "ComputeSavingsPlans"
    assert rows[SP1]["utilization"] == pytest.approx(0.75)
    assert rows[SP1]["unused_cost"] == pytest.approx(20.0)
    assert rows[RI1]["term"] == "1yr"  # derived from the reservation's start and end time
    assert rows[RI1]["utilization"] == pytest.approx(30.0 / 39.3)
    assert rows[RI1]["unused_cost"] == pytest.approx(9.3)


def test_series_is_per_period_and_kind(dataset):
    result = commit(dataset, granularity="day")
    by_key = {(s["period"], s["kind"]): s for s in result["series"]}
    assert by_key[("2026-07-01", "savings_plan")]["utilization"] == pytest.approx(40.0 / 60.0)
    assert by_key[("2026-07-02", "savings_plan")]["utilization"] == pytest.approx(1.0)
    assert by_key[("2026-07-02", "reservation")]["utilization"] == pytest.approx(30.0 / 30.3)
    monthly = commit(dataset, granularity="month")["series"]
    assert {(s["period"], s["kind"]) for s in monthly} == {
        ("2026-07-01", "savings_plan"), ("2026-07-01", "reservation")
    }


# --- ranges and filters ----------------------------------------------------


def test_a_range_takes_its_share_of_a_monthly_fee(dataset):
    day = dt.date(2026, 7, 15)
    ri = kind(commit(dataset, start=day, end=day), "reservation")
    assert ri["unused_cost"] == pytest.approx(0.3)
    assert ri["effective_cost"] == 0
    assert ri["utilization"] == pytest.approx(0.0)
    first = dt.date(2026, 7, 1)
    sp = kind(commit(dataset, start=first, end=first), "savings_plan")
    assert sp["utilization"] == pytest.approx(40.0 / 60.0)


def test_account_filter_narrows_every_row_by_its_own_account(dataset):
    sp = kind(commit(dataset, filters=(Filter("account", "in", (B,)),)), "savings_plan")
    # Only the covered usage of account B; the fee line belongs to account A.
    assert sp["effective_cost"] == pytest.approx(20.0)
    assert sp["unused_cost"] == 0


def test_service_filter_does_not_apply_to_fee_rows(dataset):
    result = commit(dataset, filters=(Filter("service", "in", ("AmazonRDS",)),))
    sp, ri = kind(result, "savings_plan"), kind(result, "reservation")
    assert sp["effective_cost"] == 0 and sp["unused_cost"] == pytest.approx(20.0)
    assert ri["effective_cost"] == pytest.approx(30.0)
    assert ri["unused_cost"] == pytest.approx(9.3)
    assert [r["service"] for r in result["coverage_by_service"]] == ["AmazonRDS"]


def test_unsupported_filters_are_reported_not_applied(dataset):
    result = commit(dataset, filters=(Filter("usage_type", "in", ("nothing",)),))
    assert result["filters_ignored"] == ["usage_type"]
    assert result["total"]["commitment"] == pytest.approx(119.3)


def test_a_range_outside_the_data_is_empty_not_an_error(dataset):
    day = dt.date(2030, 1, 1)
    result = commit(dataset, start=day, end=day)
    assert result["total"]["commitment"] == 0
    assert result["total"]["utilization"] is None
    assert result["series"] == [] and result["commitments"] == []


# --- missing columns -------------------------------------------------------

PLAIN = {c: t for c, t in TYPES.items() if not c.startswith(("savings_plan_", "reservation_"))}


def test_export_without_commitment_columns_has_no_commitments(tmp_path):
    dataset = Dataset(write_export(tmp_path / "plain", ROWS, PLAIN))
    assert "commitments" not in dataset.has
    meta = dataset.meta()
    assert "commitments" not in meta["has"] and meta["commitment_kinds"] == []
    assert dataset._rows("select count(*) from information_schema.tables "
                         "where table_name = 'commitment_daily'") == [(0,)]
    with pytest.raises(ValueError, match="no Savings Plan or reservation"):
        dataset.commitments(QuerySpec())


def test_a_kind_missing_a_formula_column_is_left_out_whole(tmp_path):
    types = {c: t for c, t in TYPES.items()
             if c != "reservation_unused_recurring_fee"}  # RI unused would read as 0
    dataset = Dataset(write_export(tmp_path / "partial", ROWS, types))
    assert dataset.meta()["commitment_kinds"] == ["savings_plan"]
    assert [k["kind"] for k in commit(dataset)["by_kind"]] == ["savings_plan"]
    types = {c: t for c, t in TYPES.items() if c != "savings_plan_used_commitment"}
    dataset = Dataset(write_export(tmp_path / "partial2", ROWS, types))
    assert dataset.meta()["commitment_kinds"] == ["reservation"]


def test_no_on_demand_or_end_date_columns_degrades_without_crashing(tmp_path):
    types = {c: t for c, t in TYPES.items()
             if c not in ("pricing_public_on_demand_cost", "line_item_usage_end_date",
                          "pricing_term")}
    dataset = Dataset(write_export(tmp_path / "bare", ROWS, types))
    result = commit(dataset)
    assert result["savings_available"] is False and result["coverage_available"] is False
    assert result["total"]["savings"] is None and result["total"]["coverage"] is None
    # Without an end date a line is one day, so the RIFee stays on its start date.
    assert kind(result, "reservation")["unused_cost"] == pytest.approx(9.3)


def test_empty_commitment_rows_hide_the_tab(tmp_path):
    rows = [r for r in ROWS if r["line_item_line_item_type"] == "Usage"]
    dataset = Dataset(write_export(tmp_path / "usage", rows, TYPES))
    assert "commitments" not in dataset.has


# --- the cache and the endpoint -------------------------------------------


def test_null_and_empty_account_and_service_share_one_none_group(tmp_path):
    rows = [
        row("2026-07-01", None, "SavingsPlanCoveredUsage", account=None, od=10.0,
            savings_plan_savings_plan_a_r_n="arn:sp",
            savings_plan_savings_plan_effective_cost=4.0),
        row("2026-07-01", "", "SavingsPlanCoveredUsage", account="", od=20.0,
            savings_plan_savings_plan_a_r_n="arn:sp",
            savings_plan_savings_plan_effective_cost=6.0),
    ]
    dataset = Dataset(write_export(tmp_path / "none", rows, TYPES), cache=False)
    result = commit(dataset)
    assert [r["service"] for r in result["coverage_by_service"]] == ["(none)"]
    assert result["coverage_by_service"][0]["covered_on_demand_cost"] == pytest.approx(30.0)
    full = commit(dataset, filters=(Filter("account", "in", ("(none)",)),))
    assert kind(full, "savings_plan")["effective_cost"] == pytest.approx(10.0)


def test_cache_round_trip_keeps_the_table(tmp_path):
    path = write_export(tmp_path / "cached", ROWS, TYPES)
    first = Dataset(path)
    second = Dataset(path)
    assert second.cached and "commitments" in second.has
    assert second.commitments(QuerySpec()) == first.commitments(QuerySpec())
    assert CACHE_VERSION != "4"


def test_endpoint(dataset):
    with serving(dataset) as client:
        params = {"spec": json.dumps({"granularity": "month"})}
        assert client.get("/api/commitments", params)[0] == 403
        body = client.json("/api/commitments", params)
        assert body["total"]["utilization"] == pytest.approx(90.0 / 119.3)
        assert client.get("/api/commitments", None, headers=client.auth)[0] == 400
        bad = {"spec": json.dumps({"filters": [{"key": "service", "op": "in", "values": []}]})}
        assert client.get("/api/commitments", bad, headers=client.auth)[0] == 400


# --- the demo export -------------------------------------------------------


def test_demo_numbers_are_ratios(demo_dataset):
    result = demo_dataset.commitments(QuerySpec(granularity="month"))
    assert result["kinds"] == ["savings_plan", "reservation"]
    for bucket in [result["total"], *result["by_kind"], *result["series"], *result["commitments"]]:
        assert 0 <= bucket["utilization"] <= 1
        assert bucket["savings"] > 0
    for bucket in [result["total"], *result["by_kind"]]:
        assert 0 < bucket["coverage"] < 1
    for bucket in result["coverage_by_service"]:
        assert 0 < bucket["coverage"] < 1
    print(
        "demo commitments:",
        {k: round(result["total"][k], 4) for k in ("utilization", "coverage", "savings")},
    )


def test_region_falls_back_as_it_does_in_daily(tmp_path):
    types = {**TYPES, "product": "map(varchar, varchar)", "savings_plan_region": "varchar"}
    covered = row("2026-07-01", "AWSLambda", "SavingsPlanCoveredUsage",
                  savings_plan_savings_plan_a_r_n=SP1, product_region_code=None,
                  product={"region": "eu-west-1"}, savings_plan_region="Any")
    fee = row("2026-07-01", "ComputeSavingsPlans", "SavingsPlanRecurringFee",
              savings_plan_savings_plan_a_r_n=SP1, product_region_code=None,
              savings_plan_region="Any")
    dataset = Dataset(write_export(tmp_path, [covered, fee], types), cache=False)
    rows = dataset._rows("select is_fee, region from commitment_daily order by 1")
    assert rows == [(False, "eu-west-1"), (True, "Any")]
