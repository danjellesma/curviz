"""The query builder of plan chunk 1.2: parsing, validation, SQL and Dataset.query."""

import datetime as dt
import json
import re

import pytest

from curviz import query
from curviz.data import Dataset
from curviz.dimensions import DIMENSIONS
from curviz.query import Filter, QuerySpec
from report import report
from helpers import write_export

# The tiny export is one Parquet file with exactly the columns the chunk names.
TYPES = {
    "line_item_usage_start_date": "timestamp with time zone",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
    "line_item_line_item_type": "varchar",
    "line_item_usage_account_id": "varchar",
    "product_region_code": "varchar",
    "bill_billing_entity": "varchar",
    "resource_tags": "map(varchar, varchar)",
    "line_item_usage_amount": "double",
    "line_item_resource_id": "varchar",
    "pricing_public_on_demand_cost": "double",
}


def make_row(day, service, kind, cost, account, entity, tags, resource, amount=1.0):
    return {
        "line_item_usage_start_date": dt.datetime.fromisoformat(f"{day}T12:00:00+00:00"),
        "line_item_unblended_cost": cost,
        "line_item_product_code": service,
        "line_item_line_item_type": kind,
        "line_item_usage_account_id": account,
        "product_region_code": "us-east-1",
        "bill_billing_entity": entity,
        "resource_tags": tags,
        "line_item_usage_amount": amount,
        "line_item_resource_id": resource,
        "pricing_public_on_demand_cost": cost,
    }


TINY_ROWS = [
    make_row("2026-07-01", "AmazonS3", "Usage", 10.0, "111111111111", "AWS",
             {"team": "core"}, "r1"),
    make_row("2026-07-02", "AmazonS3", "Usage", 20.0, "222222222222", "AWS", {}, "r2"),
    make_row("2026-07-06", "AmazonEC2", "Usage", 30.0, "111111111111", "AWS",
             {"team": "web"}, "r3"),
    make_row("2026-07-07", "AmazonEC2", "Usage", 40.0, "111111111111", "AWS Marketplace",
             {"team": "web"}, "r4"),
    make_row("2026-07-08", "AmazonS3", "Credit", -5.0, "222222222222", "AWS",
             {"team": "core"}, "r5"),
    make_row("2026-08-01", "AmazonEC2", "Usage", 50.0, "222222222222", "AWS", {}, "r6"),
]


@pytest.fixture(scope="module")
def tiny(tmp_path_factory):
    return Dataset(write_export(tmp_path_factory.mktemp("tiny"), TINY_ROWS, TYPES), cache=False)


INJECTION = "x'; drop table daily; --"


@pytest.fixture(scope="module")
def injected(tmp_path_factory):
    rows = [
        make_row("2026-07-01", "AmazonS3", "Usage", 7.0, "111111111111", "AWS",
                 {INJECTION: INJECTION}, "r1"),
        make_row("2026-07-02", "AmazonEC2", "Usage", 3.0, "111111111111", "AWS", {}, "r2"),
    ]
    return Dataset(write_export(tmp_path_factory.mktemp("injected"), rows, TYPES), cache=False)


# Every dimension except usage_type, plus the resource table and tags.
HAS = {
    "account", "region", "charge_type", "account_name", "payer_account", "operation",
    "product_family", "instance_type", "purchase_option", "pricing_term", "billing_entity", "tags",
    "usage_amount", "public_on_demand_cost", "resources",
}
MEASURES = ["unblended", "net", "amortized", "net_amortized"]


def q(dataset: Dataset, **kwargs) -> dict:
    return dataset.query(QuerySpec(measure="unblended", **kwargs))


def cost(result: dict) -> float:
    return result["total"]["cost"]


# --- parse_spec -----------------------------------------------------------


def test_parse_spec_defaults_match_the_dataclass():
    assert query.parse_spec({}, HAS, MEASURES) == QuerySpec()


def test_parse_spec_round_trips_every_field():
    raw = {
        "measure": "net",
        "start": "2026-07-01",
        "end": "2026-07-31",
        "filters": [{"key": "tag:team", "op": "in", "values": ["core", "web"]}],
        "include_credits": False,
        "include_marketplace": False,
        "group_by": ["service", "account"],
        "granularity": "week",
        "top_n": 3,
        "rank_over": "selection",
        "rank_filters": [{"key": "service", "op": "not_in", "values": ["AmazonS3"]}],
        "source": "daily",
    }

    spec = query.parse_spec(raw, HAS, MEASURES)

    assert spec.measure == "net"
    assert spec.start == dt.date(2026, 7, 1)
    assert spec.end == dt.date(2026, 7, 31)
    assert spec.filters == (Filter("tag:team", "in", ("core", "web")),)
    assert spec.include_credits is False
    assert spec.include_marketplace is False
    assert spec.group_by == ("service", "account")
    assert spec.granularity == "week"
    assert spec.top_n == 3
    assert spec.rank_over == "selection"
    assert spec.rank_filters == (Filter("service", "not_in", ("AmazonS3",)),)
    assert spec.source == "daily"


BAD_SPECS = [
    pytest.param({"nope": 1}, HAS, "unknown option 'nope'", id="unknown-option"),
    pytest.param({"measure": 5}, HAS, "measure must be a string", id="measure-type"),
    pytest.param({"measure": "bogus"}, HAS, "measure 'bogus' is not available", id="measure"),
    pytest.param({"start": "July 1"}, HAS, "start must be a date", id="start-text"),
    pytest.param({"start": 5}, HAS, "start must be a date", id="start-type"),
    pytest.param({"start": "2026-08-01", "end": "2026-07-01"}, HAS, "start is after end",
                 id="start-after-end"),
    pytest.param({"top_n": True}, HAS, "top_n must be a number from 1 to 50", id="top-bool"),
    pytest.param({"top_n": 0, "group_by": ["service"]}, HAS, "top_n must be a number",
                 id="top-zero"),
    pytest.param({"top_n": 51, "group_by": ["service"]}, HAS, "top_n must be a number",
                 id="top-large"),
    pytest.param({"top_n": 3}, HAS, "top_n needs a group by", id="top-no-group"),
    pytest.param({"granularity": "year"}, HAS, "granularity must be one of", id="granularity"),
    pytest.param({"rank_over": "all"}, HAS, "rank_over must be", id="rank-over"),
    pytest.param({"rank_filters": "x"}, HAS, "rank_filters must be a list", id="rank-filters"),
    pytest.param({"rank_filters": [{"key": "nope", "op": "in", "values": ["x"]}]}, HAS,
                 "unknown dimension 'nope'", id="rank-filter-key"),
    pytest.param({"rank_filters": [{"key": "service", "op": "like", "values": ["x"]}]}, HAS,
                 "filter op must be", id="rank-filter-op"),
    pytest.param({"source": "files"}, HAS, "source must be", id="source"),
    pytest.param({"group_by": "service"}, HAS, "group_by must be a list", id="group-not-list"),
    pytest.param({"group_by": ["service", "account", "region"]}, HAS, "at most 2 keys",
                 id="group-three"),
    pytest.param({"group_by": [1]}, HAS, "group_by must be a list", id="group-type"),
    pytest.param({"group_by": ["nonsense"]}, HAS, "unknown dimension 'nonsense'",
                 id="group-unknown"),
    pytest.param({"group_by": ["usage_type"]}, HAS, "usage_type is not in this export",
                 id="group-absent"),
    pytest.param({"group_by": ["tag:team"]}, HAS - {"tags"}, "this export has no tags",
                 id="tag-no-tags"),
    pytest.param({"group_by": ["tag:"]}, HAS, "tag keys cannot be empty", id="tag-empty"),
    pytest.param({"filters": {}}, HAS, "filters must be a list", id="filters-not-list"),
    pytest.param({"filters": ["service"]}, HAS, "each filter must be an object",
                 id="filter-not-object"),
    pytest.param({"filters": [{"key": "service", "op": "in", "values": ["a"], "x": 1}]},
                 HAS, "unknown filter option 'x'", id="filter-option"),
    pytest.param({"filters": [{"key": "service", "op": "eq", "values": ["a"]}]}, HAS,
                 "filter op must be", id="filter-op"),
    pytest.param({"filters": [{"key": "service", "op": "in", "values": []}]}, HAS,
                 "filter values must be a list of 1 to 500 strings", id="filter-empty"),
    pytest.param({"filters": [{"key": "service", "op": "in", "values": ["x"] * 501}]}, HAS,
                 "filter values must be a list of 1 to 500 strings", id="filter-501"),
    pytest.param({"filters": [{"key": "service", "op": "in", "values": [1]}]}, HAS,
                 "filter values must be a list of 1 to 500 strings", id="filter-value-type"),
    pytest.param({"filters": [{"key": "usage_type", "op": "in", "values": ["a"]}]}, HAS,
                 "usage_type is not in this export", id="filter-absent"),
    pytest.param({"include_credits": 1}, HAS, "include_credits must be true or false",
                 id="credits-int"),
    pytest.param({"include_credits": "yes"}, HAS, "include_credits must be true or false",
                 id="credits-text"),
    pytest.param({"include_marketplace": "yes"}, HAS,
                 "include_marketplace must be true or false", id="marketplace-text"),
    pytest.param({"source": "resources", "group_by": ["resource_id"]}, HAS - {"resources"},
                 "this export has no resource ids", id="resources-absent"),
    pytest.param({"source": "resources"}, HAS - {"resources"},
                 "this export has no resource ids", id="resources-absent-ungrouped"),
    pytest.param({"source": "resources", "group_by": ["charge_type"]}, HAS,
                 "cannot use 'charge_type' with resource queries", id="resources-key"),
    pytest.param({"source": "resources", "granularity": "day"}, HAS,
                 "resource queries are monthly", id="resources-day"),
]


@pytest.mark.parametrize("raw, dataset_has, message", BAD_SPECS)
def test_validation_errors(raw, dataset_has, message):
    with pytest.raises(ValueError) as error:
        query.parse_spec(raw, dataset_has, MEASURES)
    assert message in str(error.value)


@pytest.mark.parametrize("raw", [
    {},
    {"group_by": ["tag:team"], "filters": [
        {"key": "tag:team", "op": "in", "values": ["(untagged)"]}], "top_n": 2},
    {"source": "resources", "group_by": ["resource_id"], "granularity": "month",
     "start": "2026-07-01", "end": "2026-08-31"},
])
def test_parse_spec_does_not_over_reject(raw):
    query.parse_spec(raw, HAS, MEASURES)


def test_a_hand_built_spec_is_validated_too():
    with pytest.raises(ValueError, match="not available"):
        query.validate_spec(QuerySpec(measure="bogus"), HAS, MEASURES)
    with pytest.raises(ValueError, match="this export has no tags"):
        query.validate_spec(QuerySpec(group_by=("tag:team",)), HAS - {"tags"}, MEASURES)


# --- injection and placeholder alignment ----------------------------------


def test_request_strings_never_reach_the_sql_text():
    tag = f"tag:{INJECTION}"
    spec = QuerySpec(
        measure="unblended",
        filters=(Filter(tag, "in", (INJECTION,)),),
        group_by=(tag,),
        granularity="day",
    )

    sql, params = query.build_sql(spec, "cost")

    assert INJECTION not in sql
    assert tag not in sql
    assert params.count(INJECTION) == 3  # the group tag key, filter tag key and value
    assert sql.count("?") == len(params)


@pytest.mark.parametrize("spec", [
    QuerySpec(),
    QuerySpec(group_by=("service",), granularity="month", top_n=3,
              start=dt.date(2026, 7, 1), end=dt.date(2026, 8, 31)),
    QuerySpec(group_by=("tag:team",), granularity="week"),
    QuerySpec(group_by=("service", "account"),
              filters=(Filter("service", "in", ("a", "b")),
                       Filter("account", "not_in", ("c",)))),
    QuerySpec(source="resources", group_by=("resource_id",), granularity="month",
              filters=(Filter("resource_id", "in", ("r1", "r2")),)),
    QuerySpec(filters=(Filter("service", "in", ("a",)),), group_by=("service",),
              rank_over="selection", top_n=1),
])
def test_every_placeholder_has_a_param(spec):
    sql, params = query.build_sql(spec, "cost")
    assert sql.count("?") == len(params)


def test_an_injected_tag_key_and_value_are_ordinary_data(injected):
    tag = f"tag:{INJECTION}"
    before = injected._rows("select count(*) from daily")[0][0]

    grouped = q(injected, group_by=(tag,))
    assert grouped["columns"] == [tag, "cost", "usage_amount", "line_items"]
    matches = [row for row in grouped["rows"] if row[0] == INJECTION]
    assert matches and matches[0][1] == pytest.approx(7.0)

    filtered = q(injected, filters=(Filter(tag, "in", (INJECTION,)),))
    assert cost(filtered) == pytest.approx(7.0)

    dimension = q(injected, group_by=("service",),
                  filters=(Filter("service", "in", (INJECTION,)),))
    assert dimension["rows"] == []

    assert injected._rows("select count(*) from daily")[0][0] == before == 2


# --- pure helpers ---------------------------------------------------------


def test_pure_helpers():
    assert query.toggle_clauses(True, True) == []
    assert query.toggle_clauses(False, False) == [
        "charge_type <> 'Credit'",
        "not marketplace",
    ]
    assert query.period_expression("daily", "day") == "day"
    assert query.period_expression("daily", "week") == "date_trunc('week', day)::date"
    assert query.period_expression("resources", "month") == (
        "date_trunc('month', month)::date"
    )
    assert query.dimension_expression("service", "daily") == ("service", [])
    assert query.dimension_expression("tag:team", "daily") == (
        "coalesce(tags[?], '(untagged)')",
        ["team"],
    )
    assert query.date_clauses("daily", None, None) == ([], [])
    assert query.date_clauses("daily", dt.date(2026, 7, 1), None) == (
        ["day >= cast(? as date)"], ["2026-07-01"]
    )
    assert query.date_clauses("resources", None, dt.date(2026, 7, 31)) == (
        ["month <= date_trunc('month', cast(? as date))"], ["2026-07-31"]
    )

    clauses, params = query.filter_clauses(
        (
            Filter("service", "in", ("a", "b")),
            Filter("service", "not_in", ("c",)),
            Filter("account", "in", ("x",)),
        ),
        "daily",
    )
    assert clauses == [
        "service in (?, ?)",
        "service not in (?)",
        "account in (?)",
    ]
    assert params == ["a", "b", "c", "x"]

    assert query.all_of((["a = ?"], [1]), ([], []), (["b", "c = ?"], [2])) == (
        ["a = ?", "b", "c = ?"], [1, 2]
    )
    assert query.where([]) == "true"
    assert query.where(["a = ?", "b"]) == "a = ? and b"

    with pytest.raises(ValueError, match="ranking needs a group by"):
        query.build_ranking_sql(QuerySpec(), "cost")


# --- filters --------------------------------------------------------------


def test_each_op_or_and_mixing(tiny):
    assert cost(q(tiny, filters=(Filter("service", "in", ("AmazonS3",)),))) == 25.0
    assert cost(q(tiny, filters=(Filter("account", "not_in", ("222222222222",)),))) == 80.0

    # Two inclusions on one key add up.
    assert cost(q(tiny, filters=(
        Filter("service", "in", ("AmazonS3",)),
        Filter("service", "in", ("AmazonEC2",)),
    ))) == 145.0

    # Two exclusions on one key both apply.
    assert cost(q(tiny, filters=(
        Filter("service", "not_in", ("AmazonS3",)),
        Filter("service", "not_in", ("AmazonEC2",)),
    ))) == 0.0

    # An exclusion narrows an inclusion on the same key, whatever their order.
    include = Filter("service", "in", ("AmazonS3", "AmazonEC2"))
    exclude = Filter("service", "not_in", ("AmazonEC2",))
    assert cost(q(tiny, filters=(include, exclude))) == 25.0
    assert cost(q(tiny, filters=(exclude, include))) == 25.0
    only_s3 = Filter("service", "in", ("AmazonS3",))
    assert cost(q(tiny, filters=(only_s3, exclude))) == 25.0
    assert cost(q(tiny, filters=(only_s3, Filter("service", "not_in", ("AmazonS3",))))) == 0.0

    # The same for a tag key, whose clause carries a parameter of its own.
    assert cost(q(tiny, filters=(
        Filter("tag:team", "in", ("core", "web")),
        Filter("tag:team", "not_in", ("web",)),
    ))) == 5.0

    # Different keys are AND'ed: S3 spend on account 111 alone.
    assert cost(q(tiny, filters=(
        Filter("service", "in", ("AmazonS3",)),
        Filter("account", "in", ("111111111111",)),
    ))) == 10.0


# --- granularity and grouping --------------------------------------------


def test_no_granularity_returns_one_aggregate_row(tiny):
    result = q(tiny)
    assert result["columns"] == ["cost", "usage_amount", "line_items"]
    assert len(result["rows"]) == 1
    assert result["rows"][0] == pytest.approx([145.0, 6.0, 6])


def test_an_empty_ungrouped_selection_returns_zeros(tiny):
    result = q(tiny, filters=(Filter("service", "in", ("no such service",)),))

    assert result["rows"] == [pytest.approx([0.0, 0.0, 0])]
    assert result["total"] == {"cost": 0.0, "line_items": 0}
    json.dumps(result)


def test_day_granularity(tiny):
    result = q(tiny, start=dt.date(2026, 7, 1), end=dt.date(2026, 7, 7),
               granularity="day")
    assert [row[0] for row in result["rows"]] == [f"2026-07-0{day}" for day in range(1, 8)]
    assert [row[1] for row in result["rows"]] == [10.0, 20.0, 0.0, 0.0, 0.0, 30.0, 40.0]


def test_week_granularity_starts_on_monday(tiny):
    # End on the last day of July so August 1 does not land in the 07-27 bucket.
    result = q(tiny, end=dt.date(2026, 7, 31), granularity="week")
    assert [(row[0], row[1]) for row in result["rows"]] == [
        ("2026-06-29", 30.0),
        ("2026-07-06", 65.0),
        ("2026-07-13", 0.0),
        ("2026-07-20", 0.0),
        ("2026-07-27", 0.0),
    ]


def test_month_granularity(tiny):
    result = q(tiny, granularity="month")
    assert [(row[0], row[1]) for row in result["rows"]] == [
        ("2026-07-01", 95.0),
        ("2026-08-01", 50.0),
    ]


def test_two_key_grouping(tiny):
    result = q(tiny, group_by=("service", "account"))
    assert result["columns"] == ["service", "account", "cost", "usage_amount", "line_items"]
    costs = {(row[0], row[1]): row[2] for row in result["rows"]}
    assert costs == {
        ("AmazonEC2", "111111111111"): 70.0,
        ("AmazonEC2", "222222222222"): 50.0,
        ("AmazonS3", "111111111111"): 10.0,
        ("AmazonS3", "222222222222"): 15.0,
    }


def test_tag_grouping_includes_untagged(tiny):
    result = q(tiny, group_by=("tag:team",))
    assert result["columns"] == ["tag:team", "cost", "usage_amount", "line_items"]
    assert {row[0]: row[1] for row in result["rows"]} == {
        "(untagged)": 70.0,
        "core": 5.0,
        "web": 70.0,
    }
    assert cost(q(tiny, filters=(Filter("tag:team", "in", ("(untagged)",)),))) == 70.0


def test_zero_fill_covers_every_day_and_group(tiny):
    result = q(tiny, start=dt.date(2026, 7, 1), end=dt.date(2026, 7, 10),
               group_by=("service",), granularity="day")

    assert len(result["rows"]) == 20  # 10 days x 2 services
    periods = {f"2026-07-{day:02d}" for day in range(1, 11)}
    services = {"AmazonEC2", "AmazonS3"}
    filled = {(row[0], row[1]) for row in result["rows"]}
    assert filled == {(period, service) for period in periods for service in services}

    values = {(row[0], row[1]): (row[2], row[4]) for row in result["rows"]}
    assert values[("2026-07-08", "AmazonEC2")] == (0.0, 0)
    assert values[("2026-07-08", "AmazonS3")] == (-5.0, 1)
    assert sum(row[2] for row in result["rows"]) == pytest.approx(cost(result))
    assert cost(result) == pytest.approx(95.0)


def test_top_n_folds_the_rest_into_other_and_keeps_the_total(tiny):
    result = q(tiny, group_by=("service",), top_n=1)

    assert result["ranking"] == ["AmazonEC2", "AmazonS3"]
    assert result["folded"] == 1
    assert {row[0]: row[1] for row in result["rows"]} == {
        "AmazonEC2": 120.0,
        "Other": 25.0,
    }
    assert sum(row[1] for row in result["rows"]) == pytest.approx(cost(result))
    assert sum(row[3] for row in result["rows"]) == result["total"]["line_items"] == 6


def test_dataset_ranking_ignores_filters_and_dates(tiny):
    only_s3 = (Filter("service", "in", ("AmazonS3",)),)

    dataset_rank = q(tiny, group_by=("service",), filters=only_s3, rank_over="dataset")
    selection_rank = q(tiny, group_by=("service",), filters=only_s3,
                       rank_over="selection")
    assert dataset_rank["ranking"] == ["AmazonEC2", "AmazonS3"]
    assert selection_rank["ranking"] == ["AmazonS3"]

    bounded = q(tiny, group_by=("service",), start=dt.date(2026, 7, 1),
                end=dt.date(2026, 7, 1), rank_over="dataset")
    assert bounded["ranking"] == ["AmazonEC2", "AmazonS3"]
    narrowed = q(tiny, group_by=("service",), start=dt.date(2026, 7, 1),
                 end=dt.date(2026, 7, 1), rank_over="selection")
    assert narrowed["ranking"] == ["AmazonS3"]


def test_rank_filters_scope_the_dataset_ranking_and_nothing_else(tiny):
    scope = (Filter("service", "not_in", ("AmazonEC2",)),)

    scoped = q(tiny, group_by=("service",), top_n=1, rank_filters=scope)
    assert scoped["ranking"] == ["AmazonS3"]
    # The rows still cover the whole selection: what the scope leaves out folds into Other.
    assert {row[0]: row[1] for row in scoped["rows"]} == {"AmazonS3": 25.0, "Other": 120.0}
    # The cached ranking of the unscoped query is a different one.
    assert q(tiny, group_by=("service",))["ranking"] == ["AmazonEC2", "AmazonS3"]


@pytest.mark.parametrize("rank_over", ["dataset", "selection"])
def test_a_resource_ranking_lists_only_the_top_n(tiny, rank_over):
    # Costs: r6 50, r4 40, r3 30, r2 20, r1 10, r5 -5.
    top = q(tiny, source="resources", group_by=("resource_id",), top_n=2, rank_over=rank_over)
    assert top["ranking"] == ["r6", "r4"]
    assert top["folded"] == 4
    assert {row[0]: row[1] for row in top["rows"]} == {"r6": 50.0, "r4": 40.0, "Other": 55.0}

    # Another top N is not answered from the cached ranking of the first.
    wider = q(tiny, source="resources", group_by=("resource_id",), top_n=3, rank_over=rank_over)
    assert wider["ranking"] == ["r6", "r4", "r3"]
    assert wider["folded"] == 3

    everything = q(tiny, source="resources", group_by=("resource_id",), rank_over=rank_over)
    assert everything["ranking"] == [] and everything["folded"] == 0
    assert len(everything["rows"]) == 6

    # Other keys of the resource table are colored, so they keep the full ranking.
    by_service = q(tiny, source="resources", group_by=("service",), top_n=1, rank_over=rank_over)
    assert by_service["ranking"] == ["AmazonEC2", "AmazonS3"]


def test_a_resource_ranking_without_a_match_is_empty(tiny):
    result = q(tiny, source="resources", group_by=("resource_id",), top_n=2,
               rank_over="selection", filters=(Filter("service", "in", ("nothing",)),))
    assert result["ranking"] == [] and result["folded"] == 0 and result["rows"] == []


# --- credits, marketplace and dates --------------------------------------


def test_credits_and_marketplace_toggles(tiny):
    cases = [
        ({}, 145.0, 6),
        ({"include_credits": False}, 150.0, 5),
        ({"include_marketplace": False}, 105.0, 5),
        ({"include_credits": False, "include_marketplace": False}, 110.0, 4),
    ]
    for kwargs, expected, count in cases:
        result = q(tiny, **kwargs)
        assert cost(result) == pytest.approx(expected)
        assert result["total"]["line_items"] == count
        assert result["columns"] == ["cost", "usage_amount", "line_items"]
        assert result["rows"][0][0] == pytest.approx(expected)


def test_date_bounds_are_inclusive_and_zero_fill_outside_the_data(tiny):
    assert cost(q(tiny, start=dt.date(2026, 7, 7), end=dt.date(2026, 7, 7))) == 40.0
    assert cost(q(tiny, start=dt.date(2026, 7, 3),
                  end=dt.date(2026, 7, 7))) == 70.0

    result = q(tiny, start=dt.date(2026, 7, 3), end=dt.date(2026, 7, 10),
               group_by=("service",), granularity="day")
    assert len(result["rows"]) == 16  # 8 days x 2 services
    empty = [row for row in result["rows"] if row[0] in ("2026-07-03", "2026-07-04")]
    assert empty and all(row[2] == 0 and row[4] == 0 for row in empty)
    assert cost(result) == pytest.approx(65.0)
    assert sum(row[2] for row in result["rows"]) == pytest.approx(65.0)


def test_a_huge_range_is_clamped_to_the_data(tiny):
    # The data runs 2026-07-01..2026-08-01. Building a calendar for 1900..2999
    # would be 400,000 days, so the range is intersected with the data first.
    result = q(tiny, start=dt.date(1900, 1, 1), end=dt.date(2999, 12, 31),
               group_by=("service",), granularity="day")

    assert len(result["rows"]) == 32 * 2  # the 32 days the data covers, 2 services
    assert cost(result) == pytest.approx(145.0)
    # The response still echoes what was asked for, not the clamped span.
    assert result["start"] == "1900-01-01"
    assert result["end"] == "2999-12-31"


def test_a_range_entirely_outside_the_data_returns_no_rows(tiny):
    before = q(tiny, start=dt.date(1900, 1, 1), end=dt.date(1901, 1, 1),
               group_by=("service",), granularity="month")
    after = q(tiny, start=dt.date(2100, 1, 1), end=dt.date(2101, 1, 1),
              granularity="day")

    assert before["rows"] == []
    assert before["total"]["cost"] == pytest.approx(0.0)
    assert before["ranking"] == ["AmazonEC2", "AmazonS3"]
    assert after["rows"] == []
    assert cost(after) == pytest.approx(0.0)


def test_a_partly_covered_range_is_clamped_at_the_edge(tiny):
    result = q(tiny, start=dt.date(2026, 6, 1), end=dt.date(2026, 7, 2),
               group_by=("service",), granularity="month")

    # Only July is in the data, and the clamp does not shave off 2026-07-01/02.
    assert {row[0] for row in result["rows"]} == {"2026-07-01"}
    assert cost(result) == pytest.approx(30.0)  # S3 on 1 July (10) and 2 July (20)


# --- Dataset.values (chunk 1.3) -------------------------------------------


def test_values_reads_a_dimension_or_a_tag_key(tiny):
    assert tiny.values("service", measure="unblended")["values"] == [
        {"value": "AmazonEC2", "cost": 120.0},
        {"value": "AmazonS3", "cost": 25.0},
    ]
    assert tiny.values("tag:team", measure="unblended")["values"] == [
        {"value": "(untagged)", "cost": 70.0},
        {"value": "web", "cost": 70.0},
        {"value": "core", "cost": 5.0},
    ]
    assert tiny.values("service", measure="unblended", q="s3")["values"] == [
        {"value": "AmazonS3", "cost": 25.0}
    ]

    with pytest.raises(ValueError, match="unknown dimension"):
        tiny.values("bogus")
    with pytest.raises(ValueError, match="limit must be a whole number"):
        tiny.values("service", limit=201)


# --- resources ------------------------------------------------------------


def test_resources_are_monthly_and_zero_filled(tiny):
    result = q(tiny, source="resources", group_by=("resource_id",), granularity="month",
               start=dt.date(2026, 7, 1), end=dt.date(2026, 8, 31))

    assert result["columns"] == ["period", "resource_id", "cost", "line_items"]
    assert len(result["rows"]) == 12  # 2 months x 6 resources
    assert sum(row[2] for row in result["rows"]) == pytest.approx(145.0)
    assert result["total"]["cost"] == pytest.approx(145.0)


def test_a_mid_month_start_still_includes_that_month(tiny):
    result = q(tiny, source="resources", group_by=("resource_id",), granularity="month",
               start=dt.date(2026, 7, 15), end=dt.date(2026, 8, 31))
    assert {row[0] for row in result["rows"]} == {"2026-07-01", "2026-08-01"}
    assert result["total"]["cost"] == pytest.approx(145.0)


def test_a_resource_filter_narrows_the_total(tiny):
    result = q(tiny, source="resources", group_by=("resource_id",), granularity="month",
               filters=(Filter("resource_id", "in", ("r1", "r2")),))
    assert result["total"]["cost"] == pytest.approx(30.0)


def test_resource_queries_ignore_the_toggles(tiny):
    # `resource_monthly` has neither a charge_type nor a marketplace column.
    result = q(tiny, source="resources", group_by=("resource_id",), granularity="month",
               include_credits=False, include_marketplace=False)
    assert result["total"]["cost"] == pytest.approx(145.0)


def test_values_search_resource_ids(tiny):
    result = tiny.values("resource_id", measure="unblended", source="resources")
    assert [row["value"] for row in result["values"]] == ["r6", "r4", "r3", "r2", "r1", "r5"]
    assert result["values"][0] == {"value": "r6", "cost": 50.0}

    found = tiny.values("resource_id", measure="unblended", q="R3", source="resources")
    assert found["values"] == [{"value": "r3", "cost": 30.0}]
    assert found["more"] is False


def test_values_source_is_validated(tiny):
    with pytest.raises(ValueError, match="source must be"):
        tiny.values("service", source="weekly")
    with pytest.raises(ValueError, match="cannot use 'charge_type' with resource queries"):
        tiny.values("charge_type", source="resources")
    with pytest.raises(ValueError, match="unknown dimension 'resource_id'"):
        tiny.values("resource_id")  # daily has no resource ids


# --- result shape ---------------------------------------------------------


def test_result_is_json_and_cells_keep_their_types(tiny):
    start, end = dt.date(2026, 7, 2), dt.date(2026, 7, 9)
    result = q(tiny, start=start, end=end, group_by=("service",), granularity="day")

    json.dumps(result)
    assert result["start"] == start.isoformat()
    assert result["end"] == end.isoformat()
    assert len(result["rows"]) == 8 * 2
    for row in result["rows"]:
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", row[0])
        assert isinstance(row[-1], int)
    assert isinstance(result["total"]["line_items"], int)

    unbounded = q(tiny)
    assert unbounded["start"] == "2026-07-01"
    assert unbounded["end"] == "2026-08-01"


def test_whitelists_match_the_summary_tables(tiny):
    assert set(query.DIMENSION_COLUMNS) == {d.key for d in DIMENSIONS}
    assert all(key == value for key, value in query.DIMENSION_COLUMNS.items())
    assert set(query.RESOURCE_COLUMNS) == {
        "resource_id", "service", "account", "region", "usage_type",
    }
    columns = {row[0] for row in tiny._rows("describe resource_monthly")}
    assert set(query.RESOURCE_COLUMNS.values()) <= columns


# --- demo data ------------------------------------------------------------


def test_demo_query_matches_the_report_totals(demo_dataset):
    summary = report(demo_dataset)
    result = demo_dataset.query(QuerySpec())

    assert result["columns"] == ["cost", "usage_amount", "line_items"]
    assert len(result["rows"]) == 1
    assert result["rows"][0][0] == pytest.approx(summary["total"])
    assert result["total"]["cost"] == pytest.approx(summary["total"])
    assert result["measure"] == summary["measure"] == demo_dataset.default_measure


def test_demo_monthly_top_n_matches_a_direct_ranking(demo_dataset):
    result = demo_dataset.query(
        QuerySpec(group_by=("service",), granularity="month", top_n=8)
    )
    expected = [
        row[0]
        for row in demo_dataset._rows(
            "select service from daily group by 1 "
            "order by sum(cost_net_amortized) desc, 1"
        )
    ]

    assert result["ranking"] == expected
    assert len(result["ranking"]) == 15
    assert result["folded"] == 7
    assert len(result["rows"]) == 13 * 9  # 13 months x (8 services + Other)
    assert sum(row[2] for row in result["rows"]) == pytest.approx(
        result["total"]["cost"]
    )


def test_demo_day_granularity_zero_fills_july(demo_dataset):
    start, end = "2026-07-01", "2026-07-31"
    result = demo_dataset.query(
        QuerySpec(start=dt.date.fromisoformat(start), end=dt.date.fromisoformat(end),
                  group_by=("service",), granularity="day")
    )
    distinct = demo_dataset._rows(
        "select count(distinct service) from daily where day between cast(? as date) "
        "and cast(? as date)",
        [start, end],
    )[0][0]
    expected = demo_dataset._rows(
        "select coalesce(sum(cost_net_amortized), 0) from daily "
        "where day between cast(? as date) and cast(? as date)",
        [start, end],
    )[0][0]

    assert len(result["rows"]) == 31 * distinct
    assert result["total"]["cost"] == pytest.approx(expected)
    assert sum(row[2] for row in result["rows"]) == pytest.approx(expected)


def test_demo_resources_query(demo_dataset):
    assert "resources" in demo_dataset.has
    result = demo_dataset.query(
        QuerySpec(source="resources", group_by=("resource_id",), granularity="month",
                  start=dt.date(2026, 7, 1), end=dt.date(2026, 7, 31))
    )
    expected = demo_dataset._rows(
        "select coalesce(sum(cost_net_amortized), 0) from resource_monthly "
        "where month = cast(? as date)",
        ["2026-07-01"],
    )[0][0]

    assert result["columns"] == ["period", "resource_id", "cost", "line_items"]
    assert result["rows"]
    assert {row[0] for row in result["rows"]} == {"2026-07-01"}
    assert result["total"]["cost"] == pytest.approx(expected)
