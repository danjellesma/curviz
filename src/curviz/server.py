"""Serve the web page and its JSON API on the loopback interface only."""

from __future__ import annotations

import datetime as dt
import json
import secrets
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.resources import files
from urllib.parse import parse_qs, urlsplit

from curviz.data import VALUES_LIMIT, VALUES_LIMIT_DEFAULT, Dataset
from curviz.query import QuerySpec, parse_spec

STATIC = {
    "/": ("index.html", "text/html"),
    "/assets/app.js": ("assets/app.js", "text/javascript"),
    "/assets/app.css": ("assets/app.css", "text/css"),
    "/assets/geist.woff2": ("assets/geist.woff2", "font/woff2"),
    "/favicon.svg": ("favicon.svg", "image/svg+xml"),
}

# A query spec is JSON in the query string, so a 400 is cheaper than parsing a body
# big enough to be an attack. 32 KB holds far more than any real view needs.
MAX_SPEC = 32 * 1024


def parse_spec_param(raw: str, dataset: Dataset) -> QuerySpec:
    """The `spec` parameter (URL-encoded JSON) as a validated :class:`QuerySpec`."""
    if not raw:
        raise ValueError("spec is required")
    if len(raw) > MAX_SPEC:
        raise ValueError(f"spec is longer than {MAX_SPEC // 1024} KB")
    try:
        decoded = json.loads(raw)
    except json.JSONDecodeError as error:
        raise ValueError(f"spec is not valid JSON: {error.msg}") from error
    return parse_spec(decoded, dataset.has, dataset.measures)


def values_limit(raw: str | None) -> int:
    """The `limit` parameter as an int; :meth:`Dataset.values` checks its range."""
    if not raw:
        return VALUES_LIMIT_DEFAULT
    try:
        return int(raw)
    except ValueError:
        raise ValueError(
            f"limit must be a whole number from {VALUES_LIMIT[0]} to {VALUES_LIMIT[1]}"
        ) from None


def values_date(query: dict[str, str], name: str) -> dt.date | None:
    """An optional `start` or `end` parameter of `/api/values`."""
    raw = query.get(name)
    if not raw:
        return None
    try:
        return dt.date.fromisoformat(raw)
    except ValueError:
        raise ValueError(f"{name} must be a date like 2026-07-01") from None


def api_body(path: str, query: dict[str, str], dataset: Dataset) -> dict | None:
    """The JSON body for one API path, or None when the path is not an API route.

    Anything this raises as ``ValueError`` is the user's mistake (400); the handler
    turns every other exception into a generic 500, so no traceback is ever served.
    """
    if path == "/api/meta":
        return dataset.meta()
    if path == "/api/query":
        return dataset.query(parse_spec_param(query.get("spec", ""), dataset))
    if path == "/api/commitments":
        return dataset.commitments(parse_spec_param(query.get("spec", ""), dataset))
    if path == "/api/discounts":
        return dataset.discounts(parse_spec_param(query.get("spec", ""), dataset))
    if path == "/api/values":
        key = query.get("key", "")
        if not key:
            raise ValueError("key is required")
        return dataset.values(
            key=key,
            q=query.get("q", ""),
            limit=values_limit(query.get("limit")),
            measure=query.get("measure"),
            source=query.get("source", "daily"),
            start=values_date(query, "start"),
            end=values_date(query, "end"),
        )
    return None


def make_server(dataset: Dataset, port: int = 0) -> tuple[ThreadingHTTPServer, str]:
    """Return a server bound to 127.0.0.1 and the token its API requires."""
    token = secrets.token_urlsafe(24)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            # A Host check stops DNS rebinding; the token stops other pages and users.
            own = self.server.server_address[1]
            if self.headers.get("Host") not in (f"127.0.0.1:{own}", f"localhost:{own}"):
                return self._send(HTTPStatus.FORBIDDEN, b"bad host", "text/plain")
            url = urlsplit(self.path)
            if url.path in STATIC:
                name, kind = STATIC[url.path]
                return self._send(HTTPStatus.OK, files("curviz").joinpath("web", name).read_bytes(), kind)
            if not url.path.startswith("/api/"):
                return self._send(HTTPStatus.NOT_FOUND, b"not found", "text/plain")
            given = self.headers.get("X-Curviz-Token", "")
            if not secrets.compare_digest(given.encode(), token.encode()):
                return self._send(HTTPStatus.FORBIDDEN, b"bad token", "text/plain")

            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            try:
                body = api_body(url.path, query, dataset)
            except ValueError as error:  # bad input, including invalid JSON and dates
                return self._send(HTTPStatus.BAD_REQUEST, str(error).encode(), "text/plain")
            except Exception:  # noqa: BLE001 -- never put a traceback in a response
                self.log_error("unhandled error for %s", url.path)
                return self._send(
                    HTTPStatus.INTERNAL_SERVER_ERROR, b"internal error", "text/plain"
                )
            if body is None:
                return self._send(HTTPStatus.NOT_FOUND, b"not found", "text/plain")
            self._send(HTTPStatus.OK, json.dumps(body).encode(), "application/json")

        def _send(self, status: HTTPStatus, body: bytes, kind: str) -> None:
            self.send_response(status)
            charset = "" if kind.startswith("font/") else "; charset=utf-8"
            self.send_header("Content-Type", kind + charset)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Security-Policy", "default-src 'self'")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args: object) -> None:
            pass

    return ThreadingHTTPServer(("127.0.0.1", port), Handler), token
