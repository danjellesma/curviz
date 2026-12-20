"""``curviz <path>`` or ``curviz --demo`` loads an export and opens the web page."""

from __future__ import annotations

import argparse
import sys
import webbrowser
from pathlib import Path

from curviz.cache import cache_dir
from curviz.data import Dataset
from curviz.server import make_server
from curviz.sources import LoadError


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="curviz", description="View AWS CUR 2.0 Parquet files on this machine."
    )
    parser.add_argument(
        "path", type=Path, nargs="?", help="a Parquet file, export folder or CURGen run"
    )
    parser.add_argument(
        "--demo",
        action="store_true",
        help="open 13 months of generated demo data instead of a path"
        " (written to the cache folder on first use)",
    )
    parser.add_argument(
        "--no-cache",
        action="store_true",
        help="read the files again instead of reusing a cached summary",
    )
    parser.add_argument("--port", type=int, default=0, help="default: any free port")
    parser.add_argument("--no-open", action="store_true", help="do not open a browser")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.demo and args.path is not None:
        parser.error("give a path or --demo, not both")
    if not args.demo and args.path is None:
        parser.error("give a path to your CUR export, or --demo to try generated data")
    if args.demo:
        from curviz.demo import ensure_demo  # only the demo needs the generator

        try:
            args.path = ensure_demo(
                cache_dir(), log=lambda line: print(line, file=sys.stderr, flush=True)
            )
        except OSError as error:
            print(f"curviz: cannot write demo data: {error}", file=sys.stderr)
            return 1

    try:
        dataset = Dataset(args.path, cache=not args.no_cache)
    except LoadError as error:
        print(f"curviz: {error}", file=sys.stderr)
        return 1
    for warning in dataset.warnings:
        print(f"warning: {warning}", file=sys.stderr)

    try:
        server, token = make_server(dataset, args.port)
    except OSError as error:
        print(f"curviz: cannot listen on port {args.port}: {error}", file=sys.stderr)
        return 1
    url = f"http://127.0.0.1:{server.server_address[1]}/#{token}"
    print(f"curviz is at {url}\nPress Ctrl+C to stop.", flush=True)
    if not args.no_open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        server.server_close()
    return 0
