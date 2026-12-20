"""Helpers shared by the tests: tiny Parquet exports and a running server."""

import json
import threading
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlencode

import duckdb

from curviz.server import make_server


def write_parquet(path: Path, rows: list[dict], types: dict[str, str]) -> Path:
    """Write a tiny Parquet file with exactly the given columns."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with duckdb.connect() as db:
        db.execute("set timezone = 'UTC'")
        db.execute(f"create table t ({', '.join(f'{c} {t}' for c, t in types.items())})")
        if rows:
            db.executemany(
                f"insert into t values ({', '.join('?' for _ in types)})",
                [[row.get(column) for column in types] for row in rows],
            )
        db.execute(f"copy t to '{path}' (format parquet)")
    return path


def write_export(root: Path, rows: list[dict], types: dict[str, str]) -> Path:
    """One file in the layout of a CUR 2.0 export."""
    return write_parquet(root / "data" / "BILLING_PERIOD=2026-07" / "f.parquet", rows, types)


class Client:
    """A JSON client for one running server; the token stays in `auth`."""

    def __init__(self, server, token: str):
        self.base = f"http://127.0.0.1:{server.server_address[1]}"
        self.token = token

    @property
    def auth(self) -> dict:
        return {"X-Curviz-Token": self.token}

    def get(
        self, path: str, params: dict | None = None, headers: dict | None = None
    ) -> tuple[int, str]:
        url = self.base + path
        if params is not None:
            url += "?" + urlencode(params)
        request = urllib.request.Request(url, headers=headers or {})
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, response.read().decode()
        except urllib.error.HTTPError as error:
            return error.code, error.read().decode()

    def json(self, path: str, params: dict | None = None) -> dict:
        status, body = self.get(path, params, headers=self.auth)
        assert status == 200, body
        return json.loads(body)


@contextmanager
def serving(dataset):
    """Serve `dataset` on a free port and yield a `Client` for it."""
    server, token = make_server(dataset)
    # `shutdown` waits for the next poll, which is half a second away by default.
    thread = threading.Thread(target=server.serve_forever, args=(0.01,), daemon=True)
    thread.start()
    try:
        yield Client(server, token)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
