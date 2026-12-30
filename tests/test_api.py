"""The HTTP endpoints of plan chunk 1.3: /api/query, /api/values and the host/token checks."""

import datetime as dt
import json

import pytest

from curviz.data import Dataset
from helpers import serving, write_export

# A deliberately small export with known values: five services over five July days.
TYPES = {
    "line_item_usage_start_date": "timestamp with time zone",
    "line_item_unblended_cost": "double",
    "line_item_product_code": "varchar",
}

INJECTION = "x'; drop table daily; --"

ROWS = [
    ("2026-07-01", "AmazonEC2", 10.0),
    ("2026-07-02", "AmazonS3", 30.0),
    ("2026-07-03", "AmazonElastiCache", 20.0),
    ("2026-07-04", INJECTION, 5.0),
    ("2026-07-05", "s3_weird", 7.0),
]


def make_row(day: str, service: str, price: float) -> dict:
    return {
        "line_item_usage_start_date": dt.datetime.fromisoformat(f"{day}T12:00:00+00:00"),
        "line_item_unblended_cost": price,
        "line_item_product_code": service,
    }


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    rows = [make_row(*row) for row in ROWS]
    return Dataset(write_export(tmp_path_factory.mktemp("api"), rows, TYPES), cache=False)


@pytest.fixture(scope="module")
def client(dataset):
    with serving(dataset) as client:
        yield client


def spec_params(**spec) -> dict:
    return {"spec": json.dumps(spec)}


ENDPOINTS = [
    pytest.param("/api/query", {"spec": json.dumps({"measure": "unblended"})}, id="query"),
    pytest.param("/api/values", {"key": "service"}, id="values"),
]


# --- the host and token checks --------------------------------------------


@pytest.mark.parametrize("path, params", ENDPOINTS)
def test_each_endpoint_requires_the_token_and_our_host(client, path, params):
    assert client.get(path, params)[0] == 403
    assert client.get(path, params, headers={"X-Curviz-Token": "wrong"})[0] == 403
    assert client.get(path, params, headers=client.auth)[0] == 200
    assert client.get(
        path, params, headers={**client.auth, "Host": "evil.example"}
    )[0] == 403


# --- /api/values -----------------------------------------------------------


def test_values_are_ranked_by_cost(client):
    assert client.json("/api/values", {"key": "service"}) == {
        "key": "service",
        "values": [
            {"value": "AmazonS3", "cost": 30.0},
            {"value": "AmazonElastiCache", "cost": 20.0},
            {"value": "AmazonEC2", "cost": 10.0},
            {"value": "s3_weird", "cost": 7.0},
            {"value": INJECTION, "cost": 5.0},
        ],
        "more": False,
    }


def test_values_cost_follows_the_date_range(client):
    # Inclusive on both ends. Values without cost in the range stay listed, at 0, by name.
    body = client.json(
        "/api/values", {"key": "service", "start": "2026-07-02", "end": "2026-07-03"}
    )
    assert body["values"] == [
        {"value": "AmazonS3", "cost": 30.0},
        {"value": "AmazonElastiCache", "cost": 20.0},
        {"value": "AmazonEC2", "cost": 0.0},
        {"value": "s3_weird", "cost": 0.0},
        {"value": INJECTION, "cost": 0.0},
    ]

    only_start = client.json("/api/values", {"key": "service", "start": "2026-07-05"})
    assert only_start["values"][0] == {"value": "s3_weird", "cost": 7.0}


@pytest.mark.parametrize(
    "params, message",
    [
        ({"start": "July"}, "start must be a date like 2026-07-01"),
        ({"end": "2026-13-01"}, "end must be a date like 2026-07-01"),
        ({"start": "2026-07-03", "end": "2026-07-02"}, "start must not be after end"),
    ],
)
def test_a_bad_values_date_is_a_400(client, params, message):
    status, body = client.get(
        "/api/values", {"key": "service", **params}, headers=client.auth
    )
    assert status == 400
    assert message in body


def test_values_search_is_case_insensitive(client):
    for query in ("ec2", "EC2", "Ec2"):
        body = client.json("/api/values", {"key": "service", "q": query})
        assert [entry["value"] for entry in body["values"]] == ["AmazonEC2"]

    body = client.json("/api/values", {"key": "service", "q": "S3"})
    assert body["values"] == [
        {"value": "AmazonS3", "cost": 30.0},
        {"value": "s3_weird", "cost": 7.0},
    ]


def test_values_search_treats_wildcards_as_text(client):
    # The match is `contains`, not LIKE: `_` matches only a literal underscore.
    body = client.json("/api/values", {"key": "service", "q": "3_"})
    assert [entry["value"] for entry in body["values"]] == ["s3_weird"]


def test_a_search_string_is_data_not_sql(client, dataset):
    body = client.json("/api/values", {"key": "service", "q": "drop table"})
    assert body["values"] == [{"value": INJECTION, "cost": 5.0}]

    # The whole string is also a substring of itself, so it finds that one value;
    # nothing is executed and the table is still there afterwards.
    assert client.json("/api/values", {"key": "service", "q": INJECTION})["values"] == [
        {"value": INJECTION, "cost": 5.0}
    ]
    assert dataset._rows("select count(*) from daily")[0][0] == len(ROWS)


@pytest.mark.parametrize(
    "limit, values, more",
    [
        ("1", ["AmazonS3"], True),
        ("2", ["AmazonS3", "AmazonElastiCache"], True),
        ("3", ["AmazonS3", "AmazonElastiCache", "AmazonEC2"], True),
        ("4", ["AmazonS3", "AmazonElastiCache", "AmazonEC2", "s3_weird"], True),
        ("5", ["AmazonS3", "AmazonElastiCache", "AmazonEC2", "s3_weird", INJECTION], False),
        ("200", ["AmazonS3", "AmazonElastiCache", "AmazonEC2", "s3_weird", INJECTION], False),
    ],
)
def test_values_limit_and_more(client, limit, values, more):
    body = client.json("/api/values", {"key": "service", "limit": limit})
    assert [entry["value"] for entry in body["values"]] == values
    assert body["more"] is more


def test_more_counts_the_search_not_the_dimension(client):
    body = client.json("/api/values", {"key": "service", "q": "s3", "limit": "1"})
    assert body["values"] == [{"value": "AmazonS3", "cost": 30.0}]
    assert body["more"] is True


@pytest.mark.parametrize("limit", ["0", "-1", "201", "5000", "abc", "2.5"])
def test_a_bad_limit_is_a_400(client, limit):
    status, body = client.get(
        "/api/values", {"key": "service", "limit": limit}, headers=client.auth
    )
    assert status == 400
    assert "limit" in body


@pytest.mark.parametrize(
    "params",
    [
        pytest.param({"key": "bogus"}, id="unknown-dimension"),
        pytest.param({"key": "tag:team"}, id="no-tags-column"),
        pytest.param({}, id="missing-key"),
    ],
)
def test_a_bad_values_key_is_a_400(client, params):
    status, body = client.get("/api/values", params, headers=client.auth)
    assert status == 400, body


def test_a_values_measure_is_checked_too(client):
    status, body = client.get(
        "/api/values", {"key": "service", "measure": "bogus"}, headers=client.auth
    )
    assert status == 400
    assert "unknown measure" in body


# --- /api/query ------------------------------------------------------------


def test_query_returns_the_aggregate(client):
    body = client.json(
        "/api/query",
        spec_params(
            measure="unblended",
            group_by=["service"],
            granularity="day",
            start="2026-07-01",
            end="2026-07-05",
        ),
    )

    assert body["start"] == "2026-07-01"
    assert body["end"] == "2026-07-05"
    assert body["columns"] == ["period", "service", "cost", "usage_amount", "line_items"]
    assert len(body["rows"]) == 5 * 5  # 5 days x 5 services, zero-filled
    cells = {(row[0], row[1]): row[2] for row in body["rows"]}
    assert cells[("2026-07-02", "AmazonS3")] == 30.0
    assert cells[("2026-07-03", "AmazonS3")] == 0.0
    assert sum(row[2] for row in body["rows"]) == pytest.approx(72.0)
    assert body["total"]["cost"] == pytest.approx(72.0)
    assert body["ranking"] == [
        "AmazonS3", "AmazonElastiCache", "AmazonEC2", "s3_weird", INJECTION,
    ]
    assert body["folded"] == 0


def test_query_uses_the_default_measure(client):
    body = client.json("/api/query", spec_params())
    assert body["measure"] == "unblended"  # the only measure these files support
    assert body["rows"] == [[pytest.approx(72.0), 0.0, len(ROWS)]]


@pytest.mark.parametrize(
    "raw, message",
    [
        pytest.param("{not json", "not valid JSON", id="malformed"),
        pytest.param("", "spec is required", id="empty"),
        pytest.param("null", "the query must be an object", id="null"),
        pytest.param("[]", "the query must be an object", id="list"),
        pytest.param('{"group_by": ["bogus"]}', "unknown dimension 'bogus'", id="key"),
        pytest.param('{"measure": "bogus"}', "not available", id="measure"),
        pytest.param('{"start": "July 1"}', "start must be a date", id="date"),
        pytest.param(
            '{"start": "2026-08-01", "end": "2026-07-01"}', "start is after end", id="order"
        ),
        pytest.param('{"nope": 1}', "unknown option 'nope'", id="option"),
    ],
)
def test_a_bad_spec_is_a_400_with_its_message(client, raw, message):
    status, body = client.get("/api/query", {"spec": raw}, headers=client.auth)
    assert status == 400, body
    assert message in body


def test_a_missing_spec_is_a_400(client):
    status, body = client.get("/api/query", headers=client.auth)
    assert status == 400
    assert "spec is required" in body


def test_an_oversized_spec_is_a_400_before_it_is_parsed(client):
    raw = '{"measure": "' + "x" * (32 * 1024) + '"}'
    status, body = client.get("/api/query", {"spec": raw}, headers=client.auth)
    assert status == 400
    assert "32 KB" in body


def test_an_unexpected_error_is_a_bare_500(client, dataset, monkeypatch):
    def boom(spec):
        raise RuntimeError("boom")

    monkeypatch.setattr(dataset, "query", boom)
    status, body = client.get(
        "/api/query", {"spec": '{"measure": "unblended"}'}, headers=client.auth
    )

    assert status == 500
    assert body == "internal error"
    assert "RuntimeError" not in body and "Traceback" not in body


# --- the old report endpoint is gone (chunk 3.6) --------------------------


def test_the_old_report_endpoint_is_gone(client):
    status, _ = client.get("/api/report", headers=client.auth)
    assert status == 404


def test_values_source_is_a_parameter(client):
    status, body = client.get(
        "/api/values", {"key": "resource_id", "source": "resources"}, headers=client.auth
    )
    # The small export has no resource-id column, so the resource source is refused.
    assert status == 400 and "no resource ids" in body
    assert client.get(
        "/api/values", {"key": "service", "source": "weekly"}, headers=client.auth
    )[0] == 400
