"""Measure load time and query latency on a large export (plan chunk 8.1).

Usage::

    uv run python scripts/make_demo_data.py /path/outside/the/repo/demo --scale 10
    uv run python scripts/measure_perf.py /path/outside/the/repo/demo [--runs 20]

Reports the cold load (reads the Parquet files and builds the summary cache), the cached
load (copies the cache into memory), and for every tab the p50 and p95 latency of the
requests that tab issues, for the default range (last three months) and for twelve
months. The requests mirror ``frontend/src`` (``overview/specs.ts``, ``explorer/plan.ts``,
``breakdown/plan.ts``, ``trends/specs.ts``, ``tags/specs.ts``, ``resources/model.ts``,
``commitments/model.ts``, ``discounts/queries.ts``) and go through the same ``Dataset``
methods the HTTP server calls. The cache goes to a temporary directory, never the user's.

Budget: cached load under 3 s, every request under 300 ms (p95).
"""

from __future__ import annotations

import argparse
import datetime as dt
import math
import os
import statistics
import sys
import tempfile
import time
from pathlib import Path

CACHED_LOAD_BUDGET = 3.0
QUERY_BUDGET_MS = 300.0


def p95(samples: list[float]) -> float:
    ordered = sorted(samples)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


def build_catalog(dataset, start: dt.date, end: dt.date, month_range: tuple[dt.date, dt.date]):
    """(tab, name, callable) for every request the tabs issue over [start, end]."""
    from curviz.query import Filter, QuerySpec

    def spec(**fields):
        fields.setdefault("start", start)
        fields.setdefault("end", end)
        return QuerySpec(**fields)

    def query(name_spec):
        return lambda: dataset.query(name_spec)

    span = (end - start).days + 1
    previous_end = start - dt.timedelta(days=1)
    previous = (previous_end - dt.timedelta(days=span - 1), previous_end)
    trend_start = max(dataset_min(dataset), end - dt.timedelta(days=364))
    tag_keys = dataset.tag_keys()[:12]
    has = dataset.has
    catalog = []

    def add(tab, name, call):
        catalog.append((tab, name, call))

    # Overview
    add("Overview", "services", query(spec(group_by=("service",))))
    add("Overview", "previous services", query(spec(start=previous[0], end=previous[1], group_by=("service",))))
    add("Overview", "trend (12 months, month, top 8)", query(spec(start=trend_start, group_by=("service",), granularity="month", top_n=8)))
    add("Overview", "accounts", query(spec(group_by=("account",))))
    mtd = dt.date(end.year, end.month, 1)
    add("Overview", "forecast", query(spec(start=mtd, granularity="none")))

    # Explorer: every bucket the granularity menu offers, chart (top 8) and pivot (all values).
    for gran in ("day", "week", "month"):
        add("Explorer", f"chart service {gran}", query(spec(group_by=("service",), granularity=gran, top_n=8)))
        add("Explorer", f"pivot service {gran}", query(spec(group_by=("service",), granularity=gran)))
    add("Explorer", "chart usage_type day", query(spec(group_by=("usage_type",), granularity="day", top_n=8)))
    add("Explorer", "pivot usage_type day", query(spec(group_by=("usage_type",), granularity="day")))
    add("Explorer", "chart account month", query(spec(group_by=("account",), granularity="month", top_n=8)))
    if tag_keys:
        tag = "tag:" + tag_keys[0]
        add("Explorer", f"chart {tag} day", query(spec(group_by=(tag,), granularity="day", top_n=8)))

    # Breakdown
    add("Breakdown", "service > usage_type", query(spec(group_by=("service", "usage_type"))))
    add("Breakdown", "account > region", query(spec(group_by=("account", "region"))))

    # Trends
    add("Trends", "movers by service", query(spec(group_by=("service",))))
    add("Trends", "comparison by service", query(spec(start=previous[0], end=previous[1], group_by=("service",))))
    cal_start = max(start, end - dt.timedelta(days=364))
    add("Trends", "calendar (daily total)", query(spec(start=cal_start, granularity="day")))

    # Tags: one pair of coverage requests per key, then the by-value and untagged requests.
    for key in tag_keys[:4]:
        group = "tag:" + key
        add("Tags", f"coverage total {key}", query(spec()))
        add(
            "Tags",
            f"coverage untagged {key}",
            query(spec(filters=(Filter(group, "in", ("(untagged)",)),))),
        )
    if tag_keys:
        group = "tag:" + tag_keys[0]
        add("Tags", "by value", query(spec(group_by=(group,))))
        add(
            "Tags",
            "untagged by service",
            query(spec(group_by=("service",), filters=(Filter(group, "in", ("(untagged)",)),))),
        )

    # Resources: the table, then its follow-ups for the 50 rows it returned.
    if "resources" in has:
        first = dt.date(start.year, start.month, 1)
        top = dataset.query(
            QuerySpec(start=first, end=end, group_by=("resource_id",), top_n=50, rank_over="selection", source="resources")
        )
        ids = tuple(row[0] for row in top["rows"] if row[0] != "Other")
        rspec = lambda **f: QuerySpec(start=first, end=end, source="resources", **f)  # noqa: E731
        add("Resources", "top 50", query(rspec(group_by=("resource_id",), top_n=50, rank_over="selection")))
        by_id = (Filter("resource_id", "in", ids),)
        spark_start = max(dt.date(first.year - 1, first.month, 1), dt.date(first.year, 1, 1))
        spark = QuerySpec(start=min(spark_start, first), end=end, source="resources", filters=by_id, group_by=("resource_id",), granularity="month")
        add("Resources", "sparklines", query(spark))
        add("Resources", "previous period", query(rspec(group_by=("resource_id",), filters=by_id)))
        for key in ("service", "account", "region"):
            add("Resources", f"by {key}", query(rspec(group_by=("resource_id", key), filters=by_id)))
        add("Resources", "search values", lambda: dataset.values("resource_id", q="i-0", source="resources"))

    # Discounts and Commitments
    add("Discounts", "waterfall", lambda: dataset.discounts(spec()))
    if "commitments" in has:
        gran = "day" if span <= 62 else "week" if span <= 190 else "month"
        add("Commitments", f"commitments ({gran})", lambda: dataset.commitments(spec(granularity=gran)))

    # Header pickers
    add("Header", "values service", lambda: dataset.values("service"))
    add("Header", "values usage_type search", lambda: dataset.values("usage_type", q="box"))
    add("Header", "meta", dataset.meta)
    return catalog


def dataset_min(dataset) -> dt.date:
    return dataset._rows("select min(day) from daily")[0][0]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Measure curviz load and query latency.")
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

        end = dataset._rows("select max(day) from daily")[0][0]
        ranges = {
            "default (last 3 months)": (end - dt.timedelta(days=91), end),
            "12 months": (end - dt.timedelta(days=364), end),
        }
        failures = 0
        for label, (start, stop) in ranges.items():
            print(f"\n== range: {label}, {start} to {stop}")
            print(f"{'tab':<12} {'request':<36} {'p50 ms':>8} {'p95 ms':>8}")
            worst: dict[str, float] = {}
            for tab, name, call in build_catalog(dataset, start, stop, (start, stop)):
                call()  # warm-up
                times = []
                for _ in range(args.runs):
                    t = time.perf_counter()
                    call()
                    times.append((time.perf_counter() - t) * 1000)
                high = p95(times)
                worst[tab] = max(worst.get(tab, 0.0), high)
                flag = "  OVER" if high > QUERY_BUDGET_MS else ""
                failures += high > QUERY_BUDGET_MS
                print(f"{tab:<12} {name:<36} {statistics.median(times):>8.1f} {high:>8.1f}{flag}")
            print("worst p95 per tab: " + ", ".join(f"{t} {v:.0f}" for t, v in worst.items()))
        print(f"\nrequests over {QUERY_BUDGET_MS:.0f} ms: {failures}; cached load over budget: {cached > CACHED_LOAD_BUDGET}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
