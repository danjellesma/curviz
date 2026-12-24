"""The monthly rollup and the queries routed to it (plan chunk 8.1)."""

import datetime as dt
from dataclasses import replace

import pytest

from curviz import data
from curviz.data import monthly_routable
from curviz.query import Filter, QuerySpec, build_ranking_sql

D = dt.date
MIN, MAX = D(2025, 11, 1), D(2026, 11, 30)


def spec(**fields):
    return QuerySpec(**fields)


@pytest.mark.parametrize(
    ("fields", "expected"),
    [
        (dict(granularity="month"), True),
        (dict(), True),
        (dict(start=D(2026, 3, 1), end=D(2026, 5, 31), granularity="month"), True),
        (dict(start=D(2026, 3, 1), end=D(2026, 5, 30), granularity="month"), False),
        (dict(start=D(2026, 3, 2), end=D(2026, 5, 31)), False),
        (dict(start=D(2026, 3, 1), end=D(2026, 11, 30)), True),
        (dict(start=D(2025, 10, 5), end=D(2026, 11, 30)), True),  # before the data starts
        (dict(start=D(2026, 3, 1), end=D(2027, 1, 9)), True),  # past the data's end
        (dict(granularity="week"), False),
        (dict(granularity="day"), False),
        (dict(source="resources"), False),
    ],
)
def test_routing_rule(fields, expected):
    assert monthly_routable(spec(**fields), MIN, MAX) is expected


def test_routing_needs_data():
    assert not monthly_routable(spec(), None, None)


def _rows(dataset, request, monkeypatch, routed):
    monkeypatch.setattr(data, "monthly_routable", lambda *a: routed)
    return dataset.query(request)


CASES = [
    spec(granularity="month"),
    spec(granularity="month", group_by=("service",)),
    spec(granularity="month", group_by=("service", "account"), top_n=5),
    spec(granularity="month", group_by=("tag:user_team",), top_n=3, rank_over="selection",
         start=D(2026, 2, 1), end=D(2026, 7, 31)),
    spec(group_by=("service",)),
    spec(group_by=("usage_type", "region"), start=D(2026, 1, 1), end=D(2026, 6, 30)),
    spec(group_by=("tag:user_env",), measure="unblended"),
    spec(group_by=("account_name",), measure="amortized", include_credits=False),
    spec(group_by=("service",), include_marketplace=False, start=D(2026, 4, 1)),
    spec(granularity="month", start=D(2025, 1, 1), end=D(2030, 1, 1)),
    spec(granularity="month", filters=(Filter("service", "in", ("AmazonEC2", "AmazonS3")),)),
    spec(group_by=("region",), filters=(Filter("tag:user_team", "not_in", ("data",)),)),
    spec(granularity="month", start=D(2027, 1, 1), end=D(2027, 3, 31)),  # misses the data
]


@pytest.mark.parametrize("request_spec", CASES)
def test_routed_result_equals_the_daily_path(demo_dataset, monkeypatch, request_spec):
    daily = _rows(demo_dataset, request_spec, monkeypatch, False)
    routed = _rows(demo_dataset, request_spec, monkeypatch, True)
    assert routed["columns"] == daily["columns"]
    assert routed["ranking"] == daily["ranking"]
    assert routed["folded"] == daily["folded"]
    assert routed["total"]["line_items"] == daily["total"]["line_items"]
    assert routed["total"]["cost"] == pytest.approx(daily["total"]["cost"], rel=1e-9, abs=1e-6)
    assert len(routed["rows"]) == len(daily["rows"])
    for a, b in zip(routed["rows"], daily["rows"]):
        assert a[:-3] == b[:-3]  # period and group keys
        assert a[-3:-1] == pytest.approx(b[-3:-1], rel=1e-9, abs=1e-6)  # cost, usage amount
        assert a[-1] == b[-1]  # line items


def test_routing_happens(demo_dataset, monkeypatch):
    seen = []
    original = data.build_sql
    monkeypatch.setattr(data, "build_sql", lambda s, *a: (seen.append(s.source), original(s, *a))[1])
    demo_dataset.query(spec(granularity="month", group_by=("service",)))
    demo_dataset.query(spec(granularity="day"))
    demo_dataset.query(spec(granularity="month", start=D(2026, 3, 9)))
    assert seen == ["monthly", "daily", "daily"]


def test_values_and_meta_agree_with_daily(demo_dataset):
    db = demo_dataset._db
    for column in ("service", "account", "usage_type"):
        assert db.execute(f"select count(distinct {column}) from daily").fetchone() == db.execute(
            f"select count(distinct {column}) from monthly"
        ).fetchone()
    assert demo_dataset.tag_keys() == [
        r[0] for r in db.execute("select distinct unnest(map_keys(tags)) from daily order by 1").fetchall()
    ]
    total = lambda t: db.execute(f"select sum(cost), sum(line_items) from {t}").fetchone()  # noqa: E731
    assert total("monthly")[1] == total("daily")[1]
    assert total("monthly")[0] == pytest.approx(total("daily")[0])


def test_cache_round_trip_keeps_the_rollup(demo_export):
    first = data.Dataset(demo_export.path)
    second = data.Dataset(demo_export.path)
    assert second.cache_status == "hit"
    count = lambda d: d._rows("select count(*), sum(line_items) from monthly")[0]  # noqa: E731
    assert count(first) == count(second)


@pytest.mark.parametrize("key", ["service", "usage_type", "tag:user_team"])
@pytest.mark.parametrize("credits", [True, False])
def test_dataset_ranking_from_the_rollup_matches_daily(demo_dataset, key, credits):
    request = spec(group_by=(key,), include_credits=credits, start=D(2026, 3, 9), granularity="day")
    expected = [r[0] for r in demo_dataset._rows(*build_ranking_sql(request, "cost"))]
    result = demo_dataset.query(replace(request, measure="unblended", top_n=3))
    assert result["ranking"] == expected
    assert {row[1] for row in result["rows"]} <= {*expected[:3], "Other"}
