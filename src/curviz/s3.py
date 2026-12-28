"""Read an export from S3: list it, pick files by the local rules, download only those.

Only `ListObjectsV2` and `GetObject` are ever called. The files are downloaded to a private
temporary folder in the cache directory, which is removed as soon as they are summarized.
"""

from __future__ import annotations

import errno
import hashlib
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from collections.abc import Callable, Iterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path

from curviz.cache import CACHE_VERSION, cache_dir
from curviz.sources import LoadError, _newest_manifests, discover

INSTALL_HINT = (
    "reading from S3 needs the s3 extra, which is not installed. Run "
    "uvx \"curviz[s3]\" s3://…, or install it with: pip install \"curviz[s3]\""
)

# An access point stands in for the bucket. Its ARN holds a slash, or a colon, before the name.
_ACCESS_POINT = re.compile(r"arn:[^:/]+:s3[^:/]*:[^:/]*:\d+:accesspoint[:/][^/]+", re.IGNORECASE)

# Long and specific: leftovers matching it are deleted, and CURVIZ_CACHE_DIR may be a shared folder.
_FOLDER_PREFIX = "curviz-s3-download-"
_STALE_SECONDS = 24 * 60 * 60

_PARALLEL = 8
_CHUNK = 1024 * 1024
_ATTEMPTS = 3

# The names `discover` looks at. Everything else under the prefix is ignored.
_RELEVANT = re.compile(r"(\.parquet|Manifest\.json|\.csv(\.gz|\.zip)?)$", re.IGNORECASE)


def is_s3_url(path: str) -> bool:
    return path.lower().startswith("s3://")


@dataclass(frozen=True)
class S3Object:
    key: str
    size: int
    etag: str
    modified_ns: int


def split_url(url: str) -> tuple[str, str]:
    """The bucket (or access point ARN) and the key of an ``s3://`` URL.

    A key may start with a slash: a legacy CUR whose prefix is "/" writes `s3://bucket//name/`.
    """
    rest = url[len("s3://") :]
    if access_point := _ACCESS_POINT.match(rest):
        bucket = access_point.group()
        key = rest[len(bucket) :].removeprefix("/")
    else:
        bucket, _, key = rest.partition("/")
    if not bucket:
        raise LoadError(f"{url} names no bucket; use s3://bucket/path/to/export")
    return bucket, key.rstrip("/")


def relative_parts(key: str, prefix: str) -> list[str] | None:
    """The path of `key` below `prefix`, or None when it cannot be a path inside a folder.

    Keys are free text, so one holding `..` must never decide where a file is written.
    """
    parts = key[len(prefix) :].split("/")
    if any(part in ("", ".", "..") or re.search(r'[\\\x00]', part) for part in parts):
        return None
    if os.name == "nt" and any(":" in part for part in parts):
        return None
    return parts


def format_size(size: float) -> str:
    for unit in ("bytes", "KB", "MB"):
        if size < 1000:
            return f"{size:.0f} {unit}"
        size /= 1000
    return f"{size:.1f} GB"


class S3Export:
    """One ``s3://bucket/prefix`` to load. Use as a context manager: leaving it deletes the files."""

    def __init__(
        self,
        url: str,
        profile: str | None = None,
        region: str | None = None,
        log: Callable[[str], None] = lambda line: None,
    ):
        self._bucket, self._key = split_url(url)
        self.url = f"s3://{self._bucket}" + (f"/{self._key}" if self._key else "")
        self._profile, self._region, self._log = profile, region, log
        self._objects: dict[str, S3Object] = {}  # local path -> object
        self._stop = threading.Event()

    def __enter__(self) -> S3Export:
        try:
            parent = cache_dir()
            parent.mkdir(parents=True, exist_ok=True)
            _remove_stale(parent)
            self._folder = Path(tempfile.mkdtemp(prefix=_FOLDER_PREFIX, dir=parent)).resolve()
        except OSError as error:
            raise LoadError(f"cannot create a folder for the download: {error}") from error
        return self

    def __exit__(self, kind, error, traceback) -> None:
        shutil.rmtree(self._folder, ignore_errors=True)
        # Messages about the files name the temporary folder; show where they really are.
        if isinstance(error, LoadError) and str(self._folder) in str(error):
            raise LoadError(str(error).replace(str(self._folder), self._shown)) from error

    def discover(self) -> tuple[list[str], list[str]]:
        """`sources.discover` for the prefix. The files it returns are empty until `fetch`."""
        with self._aws_errors():
            self._client = self._connect()
            prefix = f"{self._key}/" if self._key else ""
            objects = list(self._list(prefix))
            single = not objects and bool(self._key)
            if single:  # not a folder; perhaps one object
                objects = [o for o in self._list(self._key, first_page=True) if o.key == self._key]
                prefix = self._key.rpartition("/")[0]
                prefix += "/" if prefix else ""
        if not objects:
            raise LoadError(f"nothing found at {self.url}; check the bucket and path")
        self._shown = f"s3://{self._bucket}/{prefix}".rstrip("/")

        # Mirror the listing as empty files, so the rules for local folders apply unchanged.
        try:
            for item in objects:
                if not single and not _RELEVANT.search(item.key):
                    continue
                parts = relative_parts(item.key, prefix)
                if parts is None:  # leaving a data file out would make the totals wrong
                    raise LoadError(
                        f"{self.url} holds a file whose name cannot be used here: {item.key!r}. "
                        "Point curviz at a folder below it"
                    )
                path = self._folder.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                path.open("x").close()
                os.utime(path, ns=(item.modified_ns, item.modified_ns))
                self._objects[str(path)] = item
        except OSError as error:
            raise LoadError(f"cannot recreate the layout of {self.url} here: {error}") from error
        if single:
            return discover(self._folder.joinpath(*parts))
        self._download([str(path) for path in _newest_manifests(self._folder)])
        return discover(self._folder)

    def cache_key(self, sources: list[str]) -> str:
        """A name for the summary of exactly these object versions."""
        stamps = sorted(
            (f"s3://{self._bucket}/{o.key}", o.size, o.etag)
            for o in (self._objects[s] for s in sources)
        )
        lines = [CACHE_VERSION, *("\t".join(map(str, stamp)) for stamp in stamps)]
        return hashlib.sha256("\n".join(lines).encode()).hexdigest()

    def fetch(self, sources: list[str]) -> None:
        """Download the data files `discover` returned."""
        total = sum(self._objects[s].size for s in sources)
        free = shutil.disk_usage(self._folder).free
        if total > free:
            raise LoadError(
                f"the export is {format_size(total)}, but only {format_size(free)} is free in "
                f"{self._folder.parent}; set CURVIZ_CACHE_DIR to a folder on a larger disk"
            )
        files = f"{len(sources)} file{'' if len(sources) == 1 else 's'}"
        self._log(f"Downloading {files} ({format_size(total)}) from {self.url}")
        self._download(sources)

    def _connect(self):
        try:
            import boto3
            from botocore.config import Config
        except ImportError as error:
            raise LoadError(INSTALL_HINT) from error
        session = boto3.Session(profile_name=self._profile, region_name=self._region)
        config = Config(
            retries={"mode": "standard", "max_attempts": 5}, max_pool_connections=_PARALLEL
        )
        return session.client("s3", config=config)

    def _list(self, prefix: str, first_page: bool = False) -> Iterator[S3Object]:
        pages = self._client.get_paginator("list_objects_v2").paginate(
            Bucket=self._bucket, Prefix=prefix
        )
        for page in pages:
            for item in page.get("Contents", []):
                if not item["Key"].endswith("/"):  # a folder marker
                    modified = int(item["LastModified"].timestamp()) * 1_000_000_000
                    yield S3Object(item["Key"], item["Size"], item["ETag"], modified)
            if first_page:
                return

    def _download(self, paths: list[str]) -> None:
        with self._aws_errors():
            pool = ThreadPoolExecutor(_PARALLEL)
            try:
                for _ in pool.map(self._download_one, paths):
                    pass
            except BaseException:  # including Ctrl+C: do not wait for the other files
                self._stop.set()
                raise
            finally:
                pool.shutdown(cancel_futures=True)

    def _download_one(self, path: str) -> None:
        from botocore.exceptions import BotoCoreError

        item = self._objects[path]
        for attempt in range(1, _ATTEMPTS + 1):
            # IfMatch: a refresh that replaces the object after it was listed is an error,
            # never a mix of two versions of the report.
            response = self._client.get_object(
                Bucket=self._bucket, Key=item.key, IfMatch=item.etag
            )
            try:
                with closing(response["Body"]) as body, open(path, "wb") as out:
                    for chunk in body.iter_chunks(_CHUNK):
                        if self._stop.is_set():
                            return
                        out.write(chunk)
                return
            except BotoCoreError:  # the connection dropped midway; botocore does not retry this
                if attempt == _ATTEMPTS:
                    raise

    @contextmanager
    def _aws_errors(self) -> Iterator[None]:
        """Turn AWS and disk errors into a `LoadError`. AWS's messages hold no credentials."""
        try:
            yield
        except LoadError:
            raise
        except OSError as error:
            reason = "the disk is full" if error.errno == errno.ENOSPC else error
            raise LoadError(f"could not download from {self.url}: {reason}") from error
        except Exception as error:
            botocore = sys.modules.get("botocore.exceptions")
            if botocore is None or not isinstance(
                error, (botocore.BotoCoreError, botocore.ClientError)
            ):
                raise
            if isinstance(error, botocore.NoCredentialsError):
                reason = (
                    "no AWS credentials found. Sign in with the AWS CLI, "
                    "or name a profile with --profile"
                )
            elif isinstance(error, botocore.MissingDependencyException):
                reason = INSTALL_HINT  # boto3 is there, but not the crt package of the extra
            elif (
                isinstance(error, botocore.ClientError)
                and error.response.get("Error", {}).get("Code") == "PreconditionFailed"
            ):
                reason = "the export was refreshed during the download. Run curviz again"
            else:
                reason = error
            raise LoadError(f"could not read {self.url}: {reason}") from error


def _remove_stale(parent: Path) -> None:
    """Remove downloads left by a curviz that was killed before it could clean up."""
    for folder in parent.glob(f"{_FOLDER_PREFIX}*"):
        try:
            if time.time() - folder.stat().st_mtime > _STALE_SECONDS:
                shutil.rmtree(folder, ignore_errors=True)
        except OSError:  # another curviz removed it
            pass
