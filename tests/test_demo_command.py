"""``curviz --demo``: generate the demo export into the cache folder once, then reuse it."""

from importlib.metadata import version

import pytest

from curviz import cli, demo


def _fake_generate(calls):
    def generate(dest):
        calls.append(dest)
        (dest / "data").mkdir()
        return {}

    return generate


def test_ensure_demo_generates_once_and_reuses(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(demo, "generate", _fake_generate(calls))
    first = demo.ensure_demo(tmp_path)
    second = demo.ensure_demo(tmp_path)
    assert first == second == tmp_path / f"demo-v{demo.DEMO_VERSION}"
    assert (first / "data").is_dir()
    assert len(calls) == 1
    assert [p.name for p in tmp_path.iterdir()] == [first.name], "no temporary folder is left"


def test_a_failed_generation_leaves_nothing_to_reuse(tmp_path, monkeypatch):
    def broken(dest):
        (dest / "data").mkdir()
        raise RuntimeError("disk full")

    monkeypatch.setattr(demo, "generate", broken)
    with pytest.raises(RuntimeError):
        demo.ensure_demo(tmp_path)
    assert list(tmp_path.iterdir()) == []


def test_demo_flag_serves_the_cached_demo(cache_dir, monkeypatch, demo_export):
    monkeypatch.setattr(demo, "generate", lambda dest: pytest.fail("must reuse the export"))
    (cache_dir / f"demo-v{demo.DEMO_VERSION}").parent.mkdir(parents=True)
    (cache_dir / f"demo-v{demo.DEMO_VERSION}").symlink_to(demo_export.path)
    served = []

    class Server:
        server_address = ("127.0.0.1", 1)

        def serve_forever(self):
            served.append(True)

        def server_close(self):
            pass

    def make_server(dataset, port):
        assert dataset.file_count == demo_export.files
        return Server(), "token"

    monkeypatch.setattr(cli, "make_server", make_server)
    assert cli.main(["--demo", "--no-open"]) == 0
    assert served == [True]


@pytest.mark.parametrize("argv", [[], ["--demo", "some/path"]])
def test_needs_exactly_one_of_path_or_demo(argv, capsys):
    with pytest.raises(SystemExit) as exit_info:
        cli.main(argv)
    assert exit_info.value.code == 2
    assert "--demo" in capsys.readouterr().err


def test_help_lists_no_subcommands(capsys):
    with pytest.raises(SystemExit) as exit_info:
        cli.main(["--help"])
    assert exit_info.value.code == 0
    out = capsys.readouterr().out
    for removed in ("summary <path>", "export <path>", "report <path>", "--template"):
        assert removed not in out


def test_version_prints_the_installed_version(capsys):
    with pytest.raises(SystemExit) as exit_info:
        cli.main(["--version"])
    assert exit_info.value.code == 0
    assert capsys.readouterr().out == f"curviz {version('curviz')}\n"
