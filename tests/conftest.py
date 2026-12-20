"""Shared fixtures: a redirected summary cache and the chunk 0.1 demo export."""

import time
import types

import pytest

from curviz import demo
from curviz.data import Dataset


@pytest.fixture(autouse=True)
def cache_dir(tmp_path, monkeypatch):
    """Never write summary caches into the real home directory during tests."""
    path = tmp_path / "cache"
    monkeypatch.setenv("CURVIZ_CACHE_DIR", str(path))
    return path


@pytest.fixture(scope="session")
def demo_generator():
    """The generator module, for tests that want to call ``generate`` directly."""
    return demo


@pytest.fixture(scope="session")
def demo_export(tmp_path_factory, demo_generator):
    """The demo export, generated once per session (a few seconds).

    Generation only writes files, so it needs no redirected summary cache.
    """
    path = tmp_path_factory.mktemp("curviz-demo")
    started = time.perf_counter()
    result = demo_generator.generate(path)
    return types.SimpleNamespace(path=path, seconds=time.perf_counter() - started, **result)


@pytest.fixture(scope="session")
def demo_dataset(demo_export):
    """The demo export, loaded once. Tests share it, so they must only read it."""
    return Dataset(demo_export.path, cache=False)
