"""Measure load time, query latency and response sizes on a large export.

Usage::

    uv run python scripts/make_demo_data.py /path/outside/the/repo/demo --scale 10
    uv run python scripts/measure_perf.py /path/outside/the/repo/demo [--runs 20]

Reports the cold load (reads the Parquet files and builds the summary cache), the cached
load (copies the cache into memory), and for every tab the p50 and p95 latency and the
response size of the requests that tab sends, for the default range (last three months) and
for twelve months. Each tab lists what it sends when it opens, then some choices from its menus.
Reports has no requests of its own (its blocks are other tabs' cards), and Data needs only
``meta``, which the page loads once.

The requests mirror ``frontend/src`` (``overview/specs.ts``, ``explorer/plan.ts``,
``breakdown/plan.ts``, ``trends/specs.ts``, ``tags/specs.ts``, ``resources/model.ts``,
``compute/plan.ts``, ``discounts/queries.ts``, ``commitments/model.ts``, ``data/hooks.ts``):
change them together. They go through ``server.api_body`` and are encoded as JSON, so the time
is all the server's work on a request, without HTTP. The cache goes to a temporary directory,
never the user's.

Budget: cached load under 3 s, every request under 300 ms (p95).
"""

from __future__ import annotations

import argparse
import calendar
import datetime as dt
import json
import math
import os
import statistics
import sys
import tempfile
import time
from pathlib import Path
from typing import NamedTuple

CACHED_LOAD_BUDGET = 3.0
QUERY_BUDGET_MS = 300.0


def p95(samples: list[float]) -> float:
    ordered = sorted(samples)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


class Request(NamedTuple):
    """One API request: the tab that sends it, a label, and its path and query parameters."""

    tab: str
    name: str
    path: str
    params: dict[str, str]


def answer(dataset, request: Request) -> bytes:
    """The response body the server would send for `request`."""
    from curviz.server import api_body

    return json.dumps(api_body(request.path, request.params, dataset)).encode()


def trailing_months(last: dt.date, months: int) -> tuple[dt.date, dt.date]:
    """The `months` whole months ending with the month of `last`, like the page's presets."""
    index = last.year * 12 + last.month - months
    end = last.replace(day=calendar.monthrange(last.year, last.month)[1])
    return dt.date(index // 12, index % 12 + 1, 1), end


def days_before(start: dt.date, end: dt.date) -> tuple[dt.date, dt.date]:
    """The range of the same length that ends the day before `start`."""
    return start - (end - start) - dt.timedelta(days=1), start - dt.timedelta(days=1)


def build_catalog(dataset, start: dt.date, end: dt.date) -> list[Request]:
    """Every request the tabs send over the whole months from `start` to `end`."""
    has = dataset.has
    measure = dataset.default_measure
    selected = (start, end)
    previous = days_before(start, end)
    last_year = trailing_months(end, 12)
    days = (end - start).days + 1
    catalog: list[Request] = []

    def has_key(key: str) -> bool:
        return key in ("service", "resource_id") or key.startswith("tag:") or key in has

    def send(tab, name, path, dates, **fields):
        spec = {"start": dates[0].isoformat(), "end": dates[1].isoformat(), **fields}
        if all(has_key(key) for key in spec.get("group_by", ())):
            catalog.append(Request(tab, name, path, {"spec": json.dumps(spec)}))

    def query(tab, name, dates=selected, **fields):
        send(tab, name, "/api/query", dates, measure=measure, **fields)

    def values(tab, name, **params):
        catalog.append(Request(tab, name, "/api/values", {"measure": measure, **params}))

    # Overview
    data_end = dataset.meta()["date_max"]
    query("Overview", "services", group_by=["service"])
    query("Overview", "previous services", previous, group_by=["service"])
    query("Overview", "trend (12 months, month, top 8)", last_year, group_by=["service"], granularity="month", top_n=8)
    query("Overview", "accounts", group_by=["account"])
    query("Overview", "previous accounts", previous, group_by=["account"])
    if data_end < end.isoformat():  # the last month is not complete yet
        query("Overview", "forecast", (end.replace(day=1), dt.date.fromisoformat(data_end)))

    # Explorer: every bucket the granularity menu offers, chart (top 8) and pivot (all values).
    for gran in ("month", "week", "day"):
        query("Explorer", f"chart service {gran}", group_by=["service"], granularity=gran, top_n=8)
        query("Explorer", f"pivot service {gran}", group_by=["service"], granularity=gran)
    query("Explorer", "chart usage_type day", group_by=["usage_type"], granularity="day", top_n=8)
    query("Explorer", "pivot usage_type day", group_by=["usage_type"], granularity="day")
    query("Explorer", "chart account month", group_by=["account"], granularity="month", top_n=8)
    tags = [f"tag:{key}" for key in dataset.tag_keys()[:12]]
    if tags:
        query("Explorer", f"chart {tags[0]} day", group_by=[tags[0]], granularity="day", top_n=8)

    # Breakdown
    query("Breakdown", "service > usage_type", group_by=["service", "usage_type"])
    query("Breakdown", "account > region", group_by=["account", "region"])

    # Trends
    query("Trends", "movers by service", group_by=["service"])
    query("Trends", "comparison by service", previous, group_by=["service"])
    calendar_start = max(start, end - dt.timedelta(days=364))
    query("Trends", "calendar (daily total)", (calendar_start, end), granularity="day")

    # Tags: the total, the untagged part of every key, then the two cards of the first key.
    if tags:
        query("Tags", "coverage total")
        for tag in tags:
            query("Tags", f"untagged {tag}", filters=[only(tag, "(untagged)")])
        query("Tags", "by value", group_by=[tags[0]])
        query("Tags", "untagged by service", group_by=["service"], filters=[only(tags[0], "(untagged)")])

    # Resources: the table, then its follow-ups for the 50 rows it returned.
    if "resources" in has:
        query("Resources", "top 50", group_by=["resource_id"], top_n=50, rank_over="selection", source="resources")
        rows = json.loads(answer(dataset, catalog[-1]))["rows"]
        ids = sorted(row[0] for row in rows if row[0] != "Other")
        detail = {"source": "resources", "filters": [only("resource_id", *ids)]}
        months = (end.year - start.year) * 12 + end.month - start.month + 1
        months_before = trailing_months(start - dt.timedelta(days=1), months)
        query("Resources", "previous months", months_before, group_by=["resource_id"], **detail)
        query("Resources", "sparklines", last_year, group_by=["resource_id"], granularity="month", **detail)
        for key in ("service", "account", "region"):
            query("Resources", f"by {key}", group_by=["resource_id", key], **detail)
        values("Resources", "search", key="resource_id", q="i-0", limit="200", source="resources")

    # Compute: every request is scoped to EC2 instances, and so is the ranking of the chart.
    if {"instance_type", "purchase_option"} <= has:
        scope = [
            {"key": "instance_type", "op": "not_in", "values": ["(none)"]},
            only("service", "AmazonEC2"),
        ]
        chart = {"filters": scope, "rank_filters": scope, "top_n": 8, "granularity": "day" if days <= 62 else "month"}
        query("Compute", "tiles by purchase option", group_by=["purchase_option"], filters=scope)
        query("Compute", "chart by instance type", group_by=["instance_type"], **chart)
        query("Compute", "matrix", group_by=["instance_type", "purchase_option"], filters=scope)
        query("Compute", "instance type picker", group_by=["instance_type"], filters=scope)
        query("Compute", "chart by purchase option", group_by=["purchase_option"], **chart)

    # Discounts and Commitments
    if {"public_on_demand_cost", "charge_type"} <= has:
        send("Discounts", "waterfall", "/api/discounts", selected)
    if "commitments" in has:
        gran = "day" if days <= 62 else "week" if days <= 190 else "month"
        send("Commitments", f"commitments ({gran})", "/api/commitments", selected, granularity=gran)

    # Header: the "+ Filter" picker, and what the page loads first.
    dates = {"start": start.isoformat(), "end": end.isoformat()}
    values("Header", "filter values service", key="service", limit="100", **dates)
    if "usage_type" in has:
        values("Header", "filter values usage_type search", key="usage_type", q="box", limit="100", **dates)
    catalog.append(Request("Header", "meta", "/api/meta", {}))
    return catalog


def only(key: str, *values: str) -> dict:
    """A filter that keeps `values` of `key`."""
    return {"key": key, "op": "in", "values": list(values)}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Measure curviz load time, query latency and response sizes.")
    parser.add_argument("path", type=Path, help="a CUR 2.0 export, usually made with --scale 10")
    parser.add_argument("--runs", type=int, default=20, help="timed runs per request")
    args = parser.parse_args(argv)

    with tempfile.TemporaryDirectory(prefix="curviz-perf-cache-") as cache:
        os.environ["CURVIZ_CACHE_DIR"] = cache
        from curviz.data import Dataset

        started = time.perf_counter()
        first = Dataset(args.path)
        cold = time.perf_counter() - started
        status = first.cache_status
        del first
        started = time.perf_counter()
        dataset = Dataset(args.path)
        cached = time.perf_counter() - started
        started = time.perf_counter()
        dataset.meta()  # the first request a page makes; the Data tab and every filter need it
        first_meta = time.perf_counter() - started
        size = sum(f.stat().st_size for f in Path(cache).iterdir()) / 1e6
        rows = dataset._rows("select count(*), sum(line_items) from daily")[0]

        print(f"cpus: {os.cpu_count()}   python: {sys.version.split()[0]}")
        print(f"daily rows: {rows[0]:,}   line items: {int(rows[1]):,}   cache file: {size:.0f} MB")
        print(f"cold load (cache {status}): {cold:.2f} s")
        print(f"cached load (cache {dataset.cache_status}): {cached:.2f} s  budget {CACHED_LOAD_BUDGET:.0f} s")
        print(f"cached load + first meta: {cached + first_meta:.2f} s")

        last = dt.date.fromisoformat(dataset.meta()["date_max"])
        ranges = {
            "default (last 3 months)": trailing_months(last, 3),
            "12 months": trailing_months(last, 12),
        }
        failures = 0
        for label, (start, end) in ranges.items():
            print(f"\n== range: {label}, {start} to {end}")
            print(f"{'tab':<12} {'request':<36} {'p50 ms':>8} {'p95 ms':>8} {'KB':>8}")
            slowest: dict[str, float] = {}
            largest: dict[str, float] = {}
            for request in build_catalog(dataset, start, end):
                tab = request.tab
                kb = len(answer(dataset, request)) / 1000  # also the warm-up
                times = []
                for _ in range(args.runs):
                    t = time.perf_counter()
                    answer(dataset, request)
                    times.append((time.perf_counter() - t) * 1000)
                high = p95(times)
                slowest[tab] = max(slowest.get(tab, 0.0), high)
                largest[tab] = max(largest.get(tab, 0.0), kb)
                flag = "  OVER" if high > QUERY_BUDGET_MS else ""
                failures += high > QUERY_BUDGET_MS
                print(f"{tab:<12} {request.name:<36} {statistics.median(times):>8.1f} {high:>8.1f} {kb:>8.1f}{flag}")
            print("worst p95 per tab, ms: " + ", ".join(f"{t} {v:.0f}" for t, v in slowest.items()))
            print("largest response per tab, KB: " + ", ".join(f"{t} {v:.1f}" for t, v in largest.items()))
        print(f"\nrequests over {QUERY_BUDGET_MS:.0f} ms: {failures}; cached load over budget: {cached > CACHED_LOAD_BUDGET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
