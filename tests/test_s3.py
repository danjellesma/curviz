"""Reading `s3://` URLs with the real boto3 client against a small S3 server on loopback."""

import hashlib
import json
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from xml.sax.saxutils import escape

import pytest
from botocore.exceptions import EndpointConnectionError, MissingDependencyException

from curviz import cli, s3
from curviz.data import Dataset
from curviz.s3 import S3Export, relative_parts, split_url
from curviz.sources import LoadError
from helpers import write_parquet
from report import report
from test_ingest import PLAIN, plain_row

PAGE = 2  # keys per listing page, so every test pages through its listing


class FakeS3:
    """The objects of one bucket, `bucket`, and a log of the requests made for them."""

    def __init__(self):
        self.objects: dict[str, bytes] = {}
        self.gets: list[str] = []
        self.methods: set[str] = set()
        self.truncate_once: set[str] = set()
        self.before_get = lambda key: None

    def put_export(self, root: Path, prefix: str = "") -> None:
        for path in root.rglob("*"):
            if path.is_file():
                self.objects[prefix + path.relative_to(root).as_posix()] = path.read_bytes()

    def etag(self, key: str) -> str:
        return f'"{hashlib.md5(self.objects[key]).hexdigest()}"'

    @property
    def data_gets(self) -> list[str]:
        return sorted(k for k in self.gets if k.endswith(".parquet"))


@pytest.fixture
def bucket(monkeypatch, tmp_path):
    fake = FakeS3()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            fake.methods.add(self.command)
            url = urlsplit(self.path)
            name, _, key = unquote(url.path).lstrip("/").partition("/")
            if name != "bucket":
                return self.error(404, "NoSuchBucket", "The specified bucket does not exist")
            if not key:
                return self.listing({k: v[0] for k, v in parse_qs(url.query).items()})
            fake.gets.append(key)
            fake.before_get(key)
            if key not in fake.objects:
                return self.error(404, "NoSuchKey", "The specified key does not exist.")
            if self.headers.get("If-Match") != fake.etag(key):
                return self.error(412, "PreconditionFailed", "A precondition failed")
            body = fake.objects[key]
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("ETag", fake.etag(key))
            self.end_headers()
            if key in fake.truncate_once:
                fake.truncate_once.remove(key)
                body = body[: len(body) // 2]
                self.close_connection = True
            self.wfile.write(body)

        do_PUT = do_POST = do_DELETE = do_HEAD = do_GET

        def listing(self, query):
            keys = sorted(k for k in fake.objects if k.startswith(query.get("prefix", "")))
            start = int(query.get("continuation-token", 0))
            more = start + PAGE < len(keys)
            contents = "".join(
                f"<Contents><Key>{escape(k)}</Key><Size>{len(fake.objects[k])}</Size>"
                f"<LastModified>2026-10-02T00:00:00.000Z</LastModified>"
                f"<ETag>{escape(fake.etag(k))}</ETag></Contents>"
                for k in keys[start : start + PAGE]
            )
            token = f"<NextContinuationToken>{start + PAGE}</NextContinuationToken>" if more else ""
            self.xml(
                200,
                f"<ListBucketResult><IsTruncated>{str(more).lower()}</IsTruncated>"
                f"{contents}{token}</ListBucketResult>",
            )

        def error(self, status, code, message):
            self.xml(status, f"<Error><Code>{code}</Code><Message>{message}</Message></Error>")

        def xml(self, status, text):
            body = f'<?xml version="1.0" encoding="UTF-8"?>{text}'.encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True)
    thread.start()
    # Nothing of the developer's own AWS setup may leak into a test.
    for name in [n for n in os.environ if n.startswith("AWS_")]:
        monkeypatch.delenv(name)
    monkeypatch.setenv("AWS_ENDPOINT_URL_S3", f"http://127.0.0.1:{server.server_address[1]}")
    monkeypatch.setenv("AWS_CONFIG_FILE", str(tmp_path / "aws-config"))
    monkeypatch.setenv("AWS_SHARED_CREDENTIALS_FILE", str(tmp_path / "aws-credentials"))
    monkeypatch.setenv("AWS_EC2_METADATA_DISABLED", "true")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    yield fake
    server.shutdown()
    server.server_close()
    thread.join(timeout=5)


@pytest.fixture
def export(tmp_path, bucket):
    """`s3://bucket/cur/export`: a refreshed month, so two report versions with manifests."""
    root = tmp_path / "export"
    for version, cost in (("20261001T0-aaa", 10.0), ("20261002T0-bbb", 20.0)):
        inside = f"BILLING_PERIOD=2026-10/{version}"
        write_parquet(root / "data" / inside / "f-00001.parquet", [plain_row(cost)], PLAIN)
        manifest = root / "metadata" / inside / "export-Manifest.json"
        manifest.parent.mkdir(parents=True)
        names = [f"s3://bucket/cur/export/data/{inside}/f-00001.parquet"]
        manifest.write_text(json.dumps({"dataFiles": names}))
    bucket.put_export(root, "cur/export/")
    return "s3://bucket/cur/export"


NEWEST = "cur/export/data/BILLING_PERIOD=2026-10/20261002T0-bbb/f-00001.parquet"


def leftovers(cache_dir: Path) -> list[Path]:
    return [p for p in cache_dir.iterdir() if p.is_dir()]


def test_only_the_files_of_the_newest_manifest_are_downloaded(bucket, export, cache_dir):
    dataset = Dataset(S3Export(export + "/"))

    assert report(dataset, measure="unblended")["total"] == pytest.approx(20.0)
    assert bucket.data_gets == [NEWEST]
    assert len(bucket.gets) == 2  # and one manifest, not both
    assert bucket.methods == {"GET"}
    assert dataset.meta()["source"] == export
    assert any("1 other file was skipped" in w for w in dataset.warnings)
    assert leftovers(cache_dir) == []


def test_an_unchanged_export_is_not_downloaded_again(bucket, export):
    first = Dataset(S3Export(export))
    second = Dataset(S3Export(export))

    assert (first.cache_status, second.cache_status) == ("built", "hit")
    assert bucket.data_gets == [NEWEST]
    assert second.meta()["source"] == export


def test_a_changed_object_is_downloaded_again(bucket, export, tmp_path):
    Dataset(S3Export(export))
    changed = write_parquet(tmp_path / "changed.parquet", [plain_row(33.0)], PLAIN)
    bucket.objects[NEWEST] = changed.read_bytes()

    dataset = Dataset(S3Export(export))
    assert dataset.cache_status == "built"
    assert report(dataset, measure="unblended")["total"] == pytest.approx(33.0)


def test_no_cache_reads_again_and_saves_nothing(bucket, export, cache_dir):
    for _ in range(2):
        assert Dataset(S3Export(export), cache=False).cache_status == "miss"
    assert bucket.data_gets == [NEWEST, NEWEST]
    assert list(cache_dir.iterdir()) == []


def test_parquet_files_without_a_manifest(bucket, tmp_path):
    for name, cost in (("a", 1.0), ("b", 2.0), ("c", 4.0)):
        path = write_parquet(tmp_path / f"{name}.parquet", [plain_row(cost)], PLAIN)
        bucket.objects[f"flat/{name}.parquet"] = path.read_bytes()
    bucket.objects["flat/"] = b""  # the marker the S3 console creates for a folder
    bucket.objects["flat/notes.txt"] = b"ignored"
    bucket.objects["flat-2/a.parquet"] = b"a neighbour with the same start"

    dataset = Dataset(S3Export("s3://bucket/flat"))
    assert report(dataset, measure="unblended")["total"] == pytest.approx(7.0)
    assert dataset.file_count == 3


def test_one_object(bucket, export):
    dataset = Dataset(S3Export(f"s3://bucket/{NEWEST}"))
    assert report(dataset, measure="unblended")["total"] == pytest.approx(20.0)


def test_a_dropped_connection_is_retried(bucket, export):
    bucket.truncate_once.add(NEWEST)
    assert report(Dataset(S3Export(export)), measure="unblended")["total"] == pytest.approx(20.0)
    assert bucket.data_gets == [NEWEST, NEWEST]


def test_a_refresh_during_the_download_is_an_error(bucket, export, cache_dir):
    def refresh(key):
        if key == NEWEST:
            bucket.objects[key] = b"another version"

    bucket.before_get = refresh
    with pytest.raises(LoadError, match="refreshed during the download"):
        Dataset(S3Export(export))
    assert leftovers(cache_dir) == []


def test_errors_name_the_s3_location(bucket, export, cache_dir):
    bucket.objects["csv/cur-00001.csv.gz"] = b"x"
    bucket.objects["bad/f.parquet"] = b"not parquet"
    with pytest.raises(LoadError, match="^s3://bucket/csv holds 1 CSV file"):
        Dataset(S3Export("s3://bucket/csv"))
    with pytest.raises(LoadError, match="^f.parquet is not readable Parquet"):
        Dataset(S3Export("s3://bucket/bad"))
    with pytest.raises(LoadError, match="nothing found at s3://bucket/cur/exp;"):
        Dataset(S3Export("s3://bucket/cur/exp"))
    with pytest.raises(LoadError, match="could not read s3://other/x: .*NoSuchBucket"):
        Dataset(S3Export("s3://other/x"))
    assert leftovers(cache_dir) == []


def test_missing_credentials_and_profile(bucket, export, monkeypatch):
    with pytest.raises(LoadError, match="profile .*nope"):
        Dataset(S3Export(export, profile="nope"))
    monkeypatch.delenv("AWS_ACCESS_KEY_ID")
    monkeypatch.delenv("AWS_SECRET_ACCESS_KEY")
    with pytest.raises(LoadError, match="no AWS credentials found"):
        Dataset(S3Export(export))


def test_boto3_without_crt_says_what_to_install(bucket, export, monkeypatch):
    def connect(self):
        raise MissingDependencyException(msg="you need crt")

    monkeypatch.setattr(S3Export, "_connect", connect)
    with pytest.raises(LoadError, match=r"curviz\[s3\]"):
        Dataset(S3Export(export))


def test_a_full_disk_is_reported_before_downloading(bucket, export, monkeypatch):
    usage = type("usage", (), {"free": 10})
    monkeypatch.setattr(s3.shutil, "disk_usage", lambda path: usage)
    with pytest.raises(LoadError, match="only 10 bytes is free"):
        Dataset(S3Export(export))
    assert bucket.data_gets == []


def test_without_boto3_the_message_says_what_to_install(bucket, export, monkeypatch):
    monkeypatch.setitem(sys.modules, "boto3", None)
    with pytest.raises(LoadError, match=r"curviz\[s3\]"):
        Dataset(S3Export(export))


def test_keys_cannot_leave_the_download_folder(bucket, export, tmp_path, cache_dir):
    assert relative_parts("p/../../x.parquet", "p/") is None
    assert relative_parts("p//x.parquet", "p/") is None
    assert relative_parts("p/..\\x.parquet", "p/") is None
    assert relative_parts("p/a/x.parquet", "p/") == ["a", "x.parquet"]

    bucket.objects["cur/export/../../../escaped.parquet"] = b"x"
    with pytest.raises(LoadError, match="name cannot be used here"):
        Dataset(S3Export(export))
    assert not list(tmp_path.rglob("escaped.parquet"))


def test_a_prefix_starting_with_a_slash(bucket, tmp_path):
    path = write_parquet(tmp_path / "a.parquet", [plain_row(5.0)], PLAIN)
    bucket.objects["/report/year=2026/month=10/a.parquet"] = path.read_bytes()
    dataset = Dataset(S3Export("s3://bucket//report/"))
    assert report(dataset, measure="unblended")["total"] == pytest.approx(5.0)


def test_split_url():
    assert split_url("s3://b/a/c/") == ("b", "a/c")
    assert split_url("s3://b//a") == ("b", "/a")
    assert split_url("S3://b") == ("b", "")
    with pytest.raises(LoadError, match="names no bucket"):
        split_url("s3:///x")


@pytest.mark.parametrize("name", ["accesspoint/billing", "accesspoint:billing"])
def test_split_url_with_an_access_point(name):
    arn = f"arn:aws:s3:us-east-2:123456789012:{name}"
    assert split_url(f"s3://{arn}/cur/export/") == (arn, "cur/export")
    assert split_url(f"s3://{arn}") == (arn, "")


def test_an_access_point_is_what_boto3_is_asked_for(bucket, monkeypatch):
    """boto3 resolves the ARN to a host of its own, so stop at the request."""
    monkeypatch.delenv("AWS_ENDPOINT_URL_S3")
    seen = []

    def refuse(request, **_):
        seen.append(request.url)
        raise EndpointConnectionError(endpoint_url=request.url)

    connect = S3Export._connect

    def connected(self):
        client = connect(self)
        client.meta.events.register("before-send.s3", refuse)
        return client

    monkeypatch.setattr(S3Export, "_connect", connected)
    arn = "arn:aws:s3:us-east-2:123456789012:accesspoint/billing"
    with pytest.raises(LoadError, match="could not read s3://arn:aws"):
        Dataset(S3Export(f"s3://{arn}/cur/export", region="us-east-2"))
    host = "https://billing-123456789012.s3-accesspoint.us-east-2.amazonaws.com/"
    assert seen and all(url.startswith(host) and "cur%2Fexport%2F" in url for url in seen)


def test_only_old_leftovers_are_removed(bucket, export, cache_dir):
    old, recent, other = (
        cache_dir / name
        for name in ("curviz-s3-download-old", "curviz-s3-download-new", "s3-backup")
    )
    for folder in (old, recent, other):
        folder.mkdir(parents=True)
    past = time.time() - 2 * 24 * 60 * 60
    os.utime(old, (past, past))
    os.utime(other, (past, past))

    Dataset(S3Export(export))
    assert sorted(leftovers(cache_dir)) == sorted([recent, other])


def test_command_line(bucket, export, monkeypatch, capsys):
    class Server:
        server_address = ("127.0.0.1", 1)

        def serve_forever(self):
            raise KeyboardInterrupt

        def server_close(self):
            pass

    served = []
    monkeypatch.setattr(cli, "make_server", lambda d, port: served.append(d) or (Server(), "t"))
    assert cli.main([export, "--region", "eu-west-1", "--no-open"]) == 0
    assert served[0].source == export
    assert "Downloading 1 file (" in capsys.readouterr().err

    assert cli.main(["s3://bucket/none"]) == 1
    assert "curviz: nothing found at s3://bucket/none" in capsys.readouterr().err
    with pytest.raises(SystemExit):
        cli.main(["./local", "--profile", "prod"])
    assert "only apply to an s3:// URL" in capsys.readouterr().err
