"""Find the Parquet files of one export and check them before they are loaded."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path, PurePosixPath

import duckdb

from curviz.query import literal

REQUIRED = ("line_item_usage_start_date", "line_item_unblended_cost", "line_item_product_code")


class LoadError(Exception):
    """The path cannot be shown, with a message for the user."""


# `Path("s3://b/p")` collapses the double slash, so match one or two.
_REMOTE = re.compile(r"^(s3|s3a|s3n|gs|gcs|az|abfss?|https?)://?", re.IGNORECASE)

# Partition folders that mark where one export's data starts: CUR 2.0 and legacy CUR.
_PARTITION_PREFIXES = ("BILLING_PERIOD=", "year=")


def discover(path: Path) -> tuple[list[str], list[str]]:
    """Return the Parquet files to read under ``path``, and any warnings."""
    raw = str(path)
    if _REMOTE.match(raw) and not path.exists():
        url = _REMOTE.sub(lambda m: m.group(1).lower() + "://", raw, count=1)
        raise LoadError(
            f"{url} is a remote location; curviz reads local files only. Download the export "
            f"first, for example: aws s3 sync {url} ./cur-export --exclude '*' --include '*.parquet' "
            "--include '*Manifest.json', then run curviz on ./cur-export"
            if url.lower().startswith("s3")
            else f"{url} is a remote location; curviz reads local files only. Download it first."
        )
    path = path.expanduser().resolve()
    if path.is_file():
        _not_parquet(path, [path])
        return [str(path)], []
    if not path.is_dir():
        raise LoadError(f"{path} does not exist")

    if (path / "cur2").is_dir():  # a CURGen run directory, which may also hold FOCUS files
        path = path / "cur2"
    found = [p for p in sorted(path.rglob("*.parquet")) if "focus" not in p.relative_to(path).parts]
    if not found:
        _not_parquet(path, [p for p in path.rglob("*") if p.is_file()])
        raise LoadError(f"no Parquet files under {path}")
    _one_run(path, found)
    _one_export(path, found)

    manifests = _newest_manifests(path)
    if manifests:
        kept = [str(p) for p in _manifest_files(path, manifests)]
        _one_run(path, [Path(p) for p in kept])
        warnings = []
        if len(kept) < len(found):
            skipped = len(found) - len(kept)
            warnings.append(
                f"Read the files listed in the newest report manifest, so {skipped} other "
                f"file{'' if skipped == 1 else 's'} {'was' if skipped == 1 else 'were'} skipped."
            )
        covered = {period.name for m in manifests if (period := _period_dir(m)) is not None}
        dropped = sorted(
            {period.name for p in found if (period := _period_dir(p)) is not None} - covered
        )
        if dropped:
            warnings.append(
                f"No manifest for {_few(dropped)}, so "
                f"{'that month was' if len(dropped) == 1 else 'those months were'} skipped. "
                "Copy the export's metadata/ folder in full to read every month."
            )
        return kept, warnings

    _one_run(path, found)

    # An export that keeps every report version has
    # BILLING_PERIOD=YYYY-MM/<timestamp>-<execution id>/ folders. Read only the newest.
    latest: dict[Path, str] = {}
    for p in found:
        period = p.parent.parent
        if period.name.startswith("BILLING_PERIOD="):
            latest[period] = max(latest.get(period, ""), p.parent.name)
    kept = [str(p) for p in found if latest.get(p.parent.parent, p.parent.name) == p.parent.name]
    warnings = []
    if len(kept) < len(found):
        warnings.append(
            f"No report manifest, so {len(found) - len(kept)} "
            f"file{'' if len(found) - len(kept) == 1 else 's'} from older report versions "
            f"{'was' if len(found) - len(kept) == 1 else 'were'} skipped."
        )
    return kept, warnings


def _not_parquet(path: Path, candidates: list[Path]) -> None:
    """Explain CSV exports, which curviz does not read, instead of a bare "no Parquet"."""
    csv = [p for p in candidates if re.search(r"\.csv(\.gz|\.zip)?$", p.name, re.IGNORECASE)]
    if csv:
        many = len(csv) > 1
        where = (
            f"{path} holds {len(csv)} CSV file{'s' if many else ''} (such as {csv[0].name})"
            if path.is_dir()
            else f"{path.name} is a CSV file"
        )
        raise LoadError(
            f"{where}; curviz reads Parquet only. Set the export's file format "
            "to Parquet (Data Exports: \"Parquet\"; legacy CUR: \"Parquet\" compression), "
            "or convert the files first"
        )


def _export_root(path: Path, file: Path) -> Path | None:
    """The folder above the first partition folder between ``path`` and ``file``, if any."""
    parts = file.relative_to(path).parts[:-1]
    for depth, part in enumerate(parts):
        if part.startswith(_PARTITION_PREFIXES):
            return path.joinpath(*parts[:depth])
    return None


def _one_export(path: Path, found: list[Path]) -> None:
    """A folder holding several exports must not be added up (each has its own partitions)."""
    roots = sorted({root for p in found if (root := _export_root(path, p)) is not None})
    # CUR 2.0 keeps data under `<export>/data/`; count `<export>`, not `data`.
    relative = [r.relative_to(path) for r in roots]
    names = sorted({str(r.parent if r.name == "data" else r) for r in relative})
    if len(names) > 1:
        listed = ", ".join(n if n != "." else "(this folder)" for n in names[:4])
        more = "" if len(names) <= 4 else f" and {len(names) - 4} more"
        raise LoadError(
            f"{path} holds {len(names)} exports ({listed}{more}); "
            "point curviz at one of them so totals are not added up"
        )


def _one_run(path: Path, found: list[Path]) -> None:
    """A folder holding several CURGen runs must not be added up."""
    runs = {parent for p in found for parent in p.parents if parent.name == "cur2"}
    if len(runs) > 1:
        raise LoadError(f"{path} holds {len(runs)} CURGen runs; pick one so totals are not added up")


def _period_dir(path: Path) -> Path | None:
    for parent in path.parents:
        if parent.name.startswith("BILLING_PERIOD="):
            return parent
    return None


def _newest_manifests(root: Path) -> list[Path]:
    """The newest ``metadata/BILLING_PERIOD=*/.../*Manifest.json`` per billing period."""
    best: dict[Path, tuple[tuple[str, int], Path]] = {}
    for manifest in root.rglob("*Manifest.json"):
        period = _period_dir(manifest)
        if period is None or "metadata" not in manifest.relative_to(root).parts:
            continue
        version = "/".join(manifest.relative_to(period).parts[:-1])  # report version folder, if any
        try:
            stamp = manifest.stat().st_mtime_ns
        except OSError:
            stamp = 0
        rank = (version, stamp)
        if period not in best or rank > best[period][0]:
            best[period] = (rank, manifest)
    return [entry[1] for _, entry in sorted(best.items())]


def _local_file(root: Path, source: str) -> Path | None:
    """The local file a manifest entry (an S3 URI or a relative path) names, if present.

    Manifests list ``s3://bucket/prefix/data/BILLING_PERIOD=.../file.parquet``, so the
    path is matched by its suffix starting at ``data/`` (or at ``BILLING_PERIOD=``).
    """
    parts = PurePosixPath(source).parts
    for start, part in enumerate(parts):
        if part != "data" and not part.startswith("BILLING_PERIOD="):
            continue
        suffix = Path(*parts[start:])
        candidates = [root / suffix]
        if part.startswith("BILLING_PERIOD="):
            candidates.append(root / "data" / suffix)
        for candidate in candidates:
            try:
                if candidate.is_file() and root in candidate.resolve().parents:
                    return candidate
            except OSError:
                continue
    return None


def _manifest_files(root: Path, manifests: list[Path]) -> list[Path]:
    """The local data files named by the given manifests."""
    selected: list[Path] = []
    missing: list[str] = []
    for manifest in manifests:
        try:
            named = json.loads(manifest.read_text(encoding="utf-8")).get("dataFiles") or []
        except (OSError, ValueError) as error:
            raise LoadError(f"could not read the manifest {manifest.name}: {error}") from error
        # Entries resolve against the export the manifest belongs to (the folder holding its
        # `metadata/`), so a folder above one export works too.
        export = next((p.parent for p in manifest.parents if p.name == "metadata"), root)
        for entry in named:
            local = _local_file(export, str(entry))
            if local is None:
                missing.append(str(entry))
            elif local not in selected:
                selected.append(local)
    if missing:
        example = PurePosixPath(missing[0]).name
        raise LoadError(
            f"the manifest names {len(missing)} file(s) that are not in this folder, "
            f"such as {example}, so the totals would be incomplete"
        )
    if not selected:
        raise LoadError(f"the manifest under {root} names no data files")
    return selected


def short_error(error: Exception) -> str:
    """DuckDB's message without the SQL excerpt (``LINE 1: …``) it appends."""
    text = str(error).split("\n\nLINE ", 1)[0].strip()
    return text.splitlines()[0] if text else type(error).__name__


def _kind(duck_type: str) -> str:
    """A coarse type family, so INTEGER and DOUBLE count as the same thing."""
    t = duck_type.upper()
    if t.startswith(("MAP", "STRUCT", "LIST", "UNION")) or t.endswith("[]"):
        return "nested"
    if t.startswith(("TIMESTAMP", "DATE", "TIME")):
        return "date/time"
    if t.startswith(("VARCHAR", "BLOB", "UUID", "ENUM")):
        return "text"
    if t == "BOOLEAN":
        return "boolean"
    if t == "NULL":
        return "null"
    return "number"


# What the required columns must hold. Text is accepted for nothing: a CSV converted
# without types is a different problem from a CUR export.
_REQUIRED_KINDS = {
    "line_item_usage_start_date": {"date/time"},
    "line_item_unblended_cost": {"number"},
    "line_item_product_code": {"text"},
}

# Column names from legacy CUR CSV headers, kept as is by some converters.
_LEGACY_CSV_HEADER = "lineItem/UsageStartDate"


def _few(names: list[str], limit: int = 3) -> str:
    shown = ", ".join(names[:limit])
    return shown + (f" and {len(names) - limit} more" if len(names) > limit else "")


def check_files(sources: list[str]) -> list[str]:
    """Read each file's footer and explain, file by file, what is wrong with it.

    Raises `LoadError` for files that are not Parquet, that lack the required CUR columns,
    or whose columns disagree on type; returns warnings for files that load but lose data.
    Only footers are read, so this costs a few milliseconds per file.
    """
    base = Path(os.path.commonpath(sources)) if len(sources) > 1 else Path(sources[0]).parent
    def name(source: str) -> str:
        return str(Path(source).relative_to(base))

    db = duckdb.connect()
    schemas: dict[str, dict[str, str]] = {}
    unreadable: list[tuple[str, str]] = []
    for source in sources:
        try:
            rows = db.execute(f"describe select * from read_parquet({literal(source)})").fetchall()
        except duckdb.Error as error:
            unreadable.append((source, short_error(error)))
            continue
        schemas[source] = {row[0]: row[1] for row in rows}
    db.close()

    if unreadable:
        source, reason = unreadable[0]
        if "magic bytes" in reason or "too small" in reason:
            reason = "it is empty or cut short, which usually means an incomplete download"
        else:
            reason = reason.replace(source, name(source))
        if len(unreadable) == 1:
            raise LoadError(f"{name(source)} is not readable Parquet: {reason}")
        raise LoadError(
            f"{len(unreadable)} files are not readable Parquet, such as {name(source)}: {reason}"
        )

    legacy_csv = [s for s, cols in schemas.items() if _LEGACY_CSV_HEADER in cols]
    if legacy_csv:
        raise LoadError(
            f"{name(legacy_csv[0])} has legacy CUR CSV column names such as "
            f"{_LEGACY_CSV_HEADER}; curviz reads CUR 2.0 Parquet, whose columns are named "
            "like line_item_usage_start_date"
        )

    lacking = {s: [c for c in REQUIRED if c not in cols] for s, cols in schemas.items()}
    lacking = {s: missing for s, missing in lacking.items() if missing}
    if lacking:
        first, missing = next(iter(lacking.items()))
        absent = f"no {', '.join(missing)} column{'s' if len(missing) > 1 else ''}"
        if len(lacking) == len(schemas):
            raise LoadError(f"not a CUR 2.0 export: the files have {absent}")
        raise LoadError(
            f"{len(lacking)} of {len(schemas)} files are not CUR data, such as {name(first)}, "
            f"which has {absent}; remove them or point curviz at the export folder alone"
        )

    for column, kinds in _REQUIRED_KINDS.items():
        wrong = [(s, cols[column]) for s, cols in schemas.items() if _kind(cols[column]) not in kinds]
        if wrong:
            source, found = wrong[0]
            raise LoadError(
                f"{column} must be {' or '.join(sorted(kinds))}, but {name(source)} stores it as "
                f"{found}" + (f" ({len(wrong)} files do)" if len(wrong) > 1 else "")
            )

    # The same column with a different kind of type in different files breaks the union.
    seen: dict[str, dict[str, str]] = {}
    for source, cols in schemas.items():
        for column, duck_type in cols.items():
            kind = _kind(duck_type)
            if kind != "null":
                seen.setdefault(column, {}).setdefault(kind, source)
    clashes = {c: k for c, k in seen.items() if len(k) > 1}
    if clashes:
        column, kinds = next(iter(sorted(clashes.items())))
        examples = "; ".join(
            f"{kind} in {name(source)}" for kind, source in sorted(kinds.items())
        )
        extra = f" ({len(clashes) - 1} other column{'s' if len(clashes) > 2 else ''} too)" if len(clashes) > 1 else ""
        raise LoadError(
            f"the files disagree on the type of {column}: {examples}{extra}. "
            "They probably come from different exports; point curviz at one export"
        )

    warnings = []
    columns = set().union(*schemas.values())
    flat_tags = sorted(c for c in columns if c.startswith("resource_tags_"))
    if "resource_tags" not in columns and flat_tags:
        warnings.append(
            "This looks like a legacy CUR export: tags are in separate resource_tags_* columns "
            f"({_few(flat_tags, 2)}), which curviz does not read, so tags are hidden. "
            "Costs and the other dimensions load as usual."
        )
    return warnings
