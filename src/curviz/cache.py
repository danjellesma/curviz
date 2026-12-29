"""Save the summary tables of an export, so opening the same files again reads none of them."""

from __future__ import annotations

import hashlib
import json
import os
import re
import uuid
from pathlib import Path

import duckdb

from curviz import commitments
from curviz.query import literal

# Bump when the columns of `daily` change, so summaries cached by an older
# version are not reused (their filenames include this constant).
CACHE_VERSION = "10"  # 10: region fallbacks, days inside the billing period, fee spreading and empty net columns; 9: '' and NULL share one '(none)' dimension group; 8: per-file checks and their warnings; 7: the purchase_option dimension; 6: the monthly rollup (chunk 8.1); 5: the commitment_daily table (chunk 6.1)

# Every summary table: the capability that says whether an export has it (None: always there),
# and the columns that show a cached copy is not from an older layout.
TABLES = {
    "daily": (None, {"day", "currency", "service", "cost", "line_items"}),
    "monthly": (None, {"month"}),
    "resource_monthly": ("resources", {"month", "resource_id", "service", "cost"}),
    "commitment_daily": ("commitments", set(commitments.TABLE_COLUMNS)),
}

# Every new version of the files writes another summary, which can take hundreds of MB, so only
# the most recently used ones are kept.
CACHE_KEEP = 5
_CACHE_NAME = re.compile(r"[0-9a-f]{64}\.duckdb")


def cache_dir() -> Path:
    """Where summaries are cached: ``$CURVIZ_CACHE_DIR``, else the XDG cache, else ``~/.cache``."""
    override = os.environ.get("CURVIZ_CACHE_DIR")
    if override:
        return Path(override).expanduser()
    base = os.environ.get("XDG_CACHE_HOME")
    if base:
        return Path(base).expanduser() / "curviz"
    return Path.home() / ".cache" / "curviz"


def cache_key(sources: list[str]) -> str:
    """A name for the summary of exactly these file versions."""
    stamps = []
    for source in sources:
        path = Path(source).resolve()
        stat = path.stat()
        stamps.append((str(path), stat.st_size, stat.st_mtime_ns))
    lines = [CACHE_VERSION] + ["\t".join(str(part) for part in entry) for entry in sorted(stamps)]
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def _discard(path: Path) -> None:
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass


def _prune(folder: Path) -> None:
    """Keep the `CACHE_KEEP` most recently used summaries. Only files named like one go."""
    found = []
    for path in folder.glob("*.duckdb"):
        if _CACHE_NAME.fullmatch(path.name):
            try:
                found.append((path.stat().st_mtime_ns, path))
            except OSError:  # another curviz removed it
                pass
    for _, path in sorted(found, reverse=True)[CACHE_KEEP:]:
        _discard(path)


def _present(has: set[str]) -> list[str]:
    return [name for name, (capability, _) in TABLES.items() if capability is None or capability in has]


def _detach(db: duckdb.DuckDBPyConnection) -> None:
    try:
        db.execute("detach summary_cache")
    except duckdb.Error:
        pass


def read(db: duckdb.DuckDBPyConnection, path: Path) -> dict | None:
    """Copy a cached summary into `db` and return how it was loaded (what `write` was given).

    None, with the file removed, if it is unusable.
    """
    if not path.is_file():
        return None
    try:
        db.execute(f"attach {literal(str(path))} as summary_cache (read_only)")
    except duckdb.Error:
        _discard(path)
        return None
    try:
        currency, file_count, has, measures, warnings = db.execute(
            "select currency, file_count, has, measures, warnings from summary_cache.load_meta"
        ).fetchone()
        loaded = {
            "currency": currency,
            "file_count": file_count,
            "has": set(json.loads(has)),
            "measures": json.loads(measures),
            "warnings": json.loads(warnings),
        }
        for name in _present(loaded["has"]):
            db.execute(f"create table {name} as select * from summary_cache.{name}")
            columns = {row[0] for row in db.execute(f"describe {name}").fetchall()}
            if not TABLES[name][1] <= columns:
                raise ValueError(f"the cached {name} table is from an older layout")
    except (duckdb.Error, ValueError):
        for name in TABLES:
            try:
                db.execute(f"drop table if exists {name}")
            except duckdb.Error:
                pass
        _discard(path)
        return None
    finally:
        _detach(db)
    try:
        os.utime(path)  # marks it as used, for `_prune`
    except OSError:
        pass
    return loaded


def write(db: duckdb.DuckDBPyConnection, path: Path, loaded: dict) -> None:
    """Save the summary in `db` and how it was loaded, atomically.

    Raises `OSError` or `duckdb.Error` when it cannot be written, and leaves no partial file.
    """
    temp = path.with_name(f"{path.stem}.{uuid.uuid4().hex}.tmp.duckdb")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            db.execute(f"attach {literal(str(temp))} as summary_cache")
            for name in _present(loaded["has"]):
                db.execute(f"create table summary_cache.{name} as select * from {name}")
            db.execute(
                "create table summary_cache.load_meta as "
                "select ? as currency, ? as file_count, ? as has, ? as measures, ? as warnings",
                [
                    loaded["currency"],
                    loaded["file_count"],
                    json.dumps(sorted(loaded["has"])),
                    json.dumps(loaded["measures"]),
                    json.dumps(loaded["warnings"]),
                ],
            )
        finally:
            _detach(db)
        os.replace(temp, path)  # a reader sees either the old file or the complete new one
        _prune(path.parent)
    finally:
        _discard(temp)  # already renamed on success; otherwise a partial file
