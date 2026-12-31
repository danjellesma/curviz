"""`scripts/measure_perf.py`: its date ranges, and that every request it times still works."""

import datetime as dt
import importlib.util
import json
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "scripts" / "measure_perf.py"


@pytest.fixture(scope="module")
def perf():
    spec = importlib.util.spec_from_file_location("measure_perf", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(
    ("last", "months", "expected"),
    [
        ("2026-11-30", 3, ("2026-09-01", "2026-11-30")),
        ("2026-11-12", 3, ("2026-09-01", "2026-11-30")),
        ("2026-02-28", 12, ("2025-03-01", "2026-02-28")),
        ("2026-12-31", 12, ("2026-01-01", "2026-12-31")),
    ],
)
def test_a_range_is_whole_months(perf, last, months, expected):
    start, end = perf.trailing_months(dt.date.fromisoformat(last), months)
    assert (start.isoformat(), end.isoformat()) == expected


def test_the_previous_period_has_the_same_length(perf):
    start, end = perf.days_before(dt.date(2026, 9, 1), dt.date(2026, 11, 30))
    assert (start, end) == (dt.date(2026, 6, 2), dt.date(2026, 8, 31))


def test_every_request_is_answered(perf, demo_dataset):
    catalog = perf.build_catalog(demo_dataset, dt.date(2026, 9, 1), dt.date(2026, 11, 30))

    assert {request.tab for request in catalog} == {
        "Overview", "Explorer", "Breakdown", "Trends", "Tags", "Resources", "Compute",
        "Discounts", "Commitments", "Header",
    }
    names = [(request.tab, request.name) for request in catalog]
    assert len(names) == len(set(names))
    for request in catalog:
        body = json.loads(perf.answer(demo_dataset, request))
        if request.path == "/api/query":
            assert body["rows"], f"{request.tab}, {request.name}: no rows"
        if request.path == "/api/values":
            assert body["values"], f"{request.tab}, {request.name}: no values"


def test_an_export_with_only_the_basic_columns_has_fewer_requests(perf, demo_dataset, monkeypatch):
    monkeypatch.setattr(demo_dataset, "has", {"service", "account"})
    monkeypatch.setattr(demo_dataset, "tag_keys", lambda: [])
    catalog = perf.build_catalog(demo_dataset, dt.date(2026, 9, 1), dt.date(2026, 11, 30))

    tabs = {request.tab for request in catalog}
    assert not tabs & {"Tags", "Resources", "Compute", "Discounts", "Commitments"}
    assert "Explorer" in tabs
    assert not any("usage_type" in str(request.params) for request in catalog)
