import shutil
import urllib.error
import urllib.request
from pathlib import Path

import duckdb
import pytest

from curviz.data import Dataset
from curviz.query import QuerySpec
from curviz.sources import LoadError, discover
from report import report
from helpers import serving

FIXTURE = Path(__file__).parent / "fixtures" / "solo"
FILES = str(FIXTURE / "cur2/data/*/*.parquet")


def direct(sql: str):
    db = duckdb.connect()
    db.execute("set timezone = 'UTC'")
    return db.execute(sql.format(src=f"read_parquet('{FILES}', hive_partitioning=false)")).fetchall()


def test_totals_match_the_files():
    dataset = Dataset(FIXTURE)
    summary = report(dataset, measure="unblended")
    total, rows = direct("select sum(line_item_unblended_cost), count(*) from {src}")[0]
    assert summary["total"] == pytest.approx(total)
    assert summary["line_items"] == rows
    daily = dataset.query(QuerySpec(measure="unblended", granularity="day"))["rows"]
    assert sum(row[1] for row in daily) == pytest.approx(total)


def test_days_are_utc(monkeypatch):
    monkeypatch.setenv("TZ", "America/New_York")
    start = direct("select cast(min(line_item_usage_start_date) as date) from {src}")[0][0]
    assert report(Dataset(FIXTURE))["start"] == start.isoformat()


def test_filter_narrows_the_total():
    dataset = Dataset(FIXTURE)
    service = report(dataset)["breakdowns"]["service"][-1]
    assert report(dataset, {"service": service["name"]})["total"] == pytest.approx(service["cost"])


def test_optional_columns_may_be_missing(tmp_path):
    out = tmp_path / "small.parquet"
    duckdb.connect().execute(
        f"copy (select line_item_usage_start_date, line_item_unblended_cost, "
        f"line_item_product_code from read_parquet('{FILES}', hive_partitioning=false)) "
        f"to '{out}' (format parquet)"
    )
    dataset = Dataset(out)
    assert set(report(dataset)["breakdowns"]) == {"service"}
    assert dataset.meta()["tag_keys"] == []


def test_required_columns(tmp_path):
    out = tmp_path / "other.parquet"
    duckdb.connect().execute(f"copy (select 1 as a) to '{out}' (format parquet)")
    with pytest.raises(LoadError, match="not a CUR 2.0 export"):
        Dataset(out)


def test_only_the_newest_report_version_is_read(tmp_path):
    source = next(FIXTURE.glob("cur2/data/*/*.parquet"))
    for version in ("2026-10-01T00-aaa", "2026-10-02T00-bbb"):
        folder = tmp_path / "data" / "BILLING_PERIOD=2026-10" / version
        folder.mkdir(parents=True)
        shutil.copy(source, folder / "export-00001.snappy.parquet")
    found, warnings = discover(tmp_path)
    assert len(found) == 1 and "bbb" in found[0] and warnings


def test_server_requires_host_and_token():
    with serving(Dataset(FIXTURE)) as client:
        assert client.json("/api/meta")
        assert client.get("/api/meta")[0] == 403
        evil = {**client.auth, "Host": "evil.example"}
        assert client.get("/api/meta", headers=evil)[0] == 403


def test_static_pages_are_served():
    with serving(Dataset(FIXTURE)) as client:
        for path, kind, part in (
            ("/", "text/html", b'id="root"'),
            ("/assets/app.js", "text/javascript", b"curviz"),
            ("/assets/app.css", "text/css", b"{"),
            ("/assets/geist.woff2", "font/woff2", b"wOF2"),
            ("/favicon.svg", "image/svg+xml", b"<svg"),
        ):
            with urllib.request.urlopen(client.base + path) as response:
                assert response.status == 200
                assert response.headers["Content-Type"].startswith(kind)
                assert part in response.read()
