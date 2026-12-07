"""Source clones and branch names that differ only in case (#551).

PrincetonUniversity/PsyNeuLink has ``models/EGO/testing`` beside
``models/ego/testing``. On a case-insensitive disk (every default Mac disk)
git 2.52+ refuses a fetch that has to write both with its default ("files")
ref storage. ``clone_manager`` clones with reftable storage on git 2.45+,
and moves an existing clone to reftable (git 2.46+) when a fetch is refused,
falling back to fetching only the branches PsyNeuView needs.

The first tests use real git against a local bare repository whose two
branches differ only in case, and skip when the installed git (or the disk)
can't show the behaviour. The rest cover version detection and the
recovery path with a fake git.
"""

import os
import subprocess
from pathlib import Path

import pytest

from app.services import clone_manager as cm


REPO = "owner/PsyNeuLink"
UPPER = "models/EGO/testing"
LOWER = "models/ego/testing"

# Held here so the cache can be cleared even while a test has patched it out.
_GIT_VERSION = cm.git_version


@pytest.fixture(autouse=True)
def _fresh_git_version():
    _GIT_VERSION.cache_clear()
    yield
    _GIT_VERSION.cache_clear()


# ── real git ─────────────────────────────────────────────────────────────


def _env(home: Path) -> dict:
    return {
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_SYSTEM": os.devnull,
        "GIT_AUTHOR_NAME": "t",
        "GIT_AUTHOR_EMAIL": "t@t",
        "GIT_COMMITTER_NAME": "t",
        "GIT_COMMITTER_EMAIL": "t@t",
        "HOME": str(home),
        "PATH": os.environ.get("PATH", ""),
    }


def _run(args, cwd: Path) -> str:
    return subprocess.run(
        ["git", *args], cwd=str(cwd), env=_env(cwd), check=True,
        capture_output=True, text=True,
    ).stdout


def _real_version():
    v = _GIT_VERSION()
    _GIT_VERSION.cache_clear()
    return v


def _case_insensitive_disk(where: Path) -> bool:
    probe = where / "CaseProbe"
    probe.write_text("")
    try:
        return (where / "caseprobe").exists()
    finally:
        probe.unlink()


def _make_remote(tmp_path: Path) -> Path:
    """A bare repo with ``devel`` and a second commit on ``other``."""
    remote = tmp_path / "remote.git"
    remote.mkdir()
    _run(["init", "--bare", "-b", "devel"], cwd=remote)
    seed = tmp_path / "seed"
    seed.mkdir()
    _run(["init", "-b", "devel"], cwd=seed)
    (seed / "a.txt").write_text("a\n")
    _run(["add", "a.txt"], cwd=seed)
    _run(["commit", "-m", "a"], cwd=seed)
    _run(["push", str(remote), "devel"], cwd=seed)
    (seed / "b.txt").write_text("b\n")
    _run(["add", "b.txt"], cwd=seed)
    _run(["commit", "-m", "b"], cwd=seed)
    _run(["push", str(remote), "HEAD:refs/heads/other"], cwd=seed)
    return remote


def _add_case_clash(remote: Path) -> None:
    """Give ``remote`` two branches differing only in case.

    Written straight into ``packed-refs`` (one file, so the disk's case
    folding doesn't matter), which works with any git version.
    """
    devel = _run(["rev-parse", "devel"], cwd=remote).strip()
    other = _run(["rev-parse", "other"], cwd=remote).strip()
    _run(["pack-refs", "--all"], cwd=remote)
    with open(remote / "packed-refs", "a") as f:
        f.write(f"{other} refs/heads/{UPPER}\n{devel} refs/heads/{LOWER}\n")


def _remote_branches(clone: Path) -> set[str]:
    out = _run(["for-each-ref", "--format=%(refname)", "refs/remotes/origin"], cwd=clone)
    return {line.removeprefix("refs/remotes/origin/") for line in out.split()}


def _ref_format(clone: Path) -> str:
    return _run(["rev-parse", "--show-ref-format"], cwd=clone).strip()


@pytest.fixture
def local_origin(tmp_path, monkeypatch):
    """Point clone_manager at a local bare repo instead of GitHub."""
    remote = _make_remote(tmp_path)
    monkeypatch.setenv("PSYNEUVIEW_CLONE_ROOT", str(tmp_path / "sources"))
    monkeypatch.setattr(cm, "_https_url", lambda repo: str(remote))
    return remote


def test_real_new_clone_is_reftable_and_keeps_both_names(local_origin):
    v = _real_version()
    if v is None or v[:2] < (2, 45):
        pytest.skip(f"git {v} predates reftable clones (2.45)")
    _add_case_clash(local_origin)

    lines: list[str] = []
    clone = cm.ensure_clone(REPO, None, lines.append)

    assert _ref_format(clone) == "reftable"
    assert {UPPER, LOWER} <= _remote_branches(clone)
    assert any("--ref-format=reftable" in line for line in lines)

    # A later fetch that moves both clashing branches still works.
    cm.ensure_clone(REPO, None, lines.append)
    assert {UPPER, LOWER} <= _remote_branches(clone)


def test_real_existing_files_clone_is_migrated_and_fetch_retried(local_origin, tmp_path):
    v = _real_version()
    if v is None or v[:2] < (2, 52):
        pytest.skip(f"git {v} doesn't refuse case-clashing refs (needs 2.52+)")
    if not _case_insensitive_disk(tmp_path):
        pytest.skip("the clash only happens on a case-insensitive disk")

    # A clone made before #551: "files" ref storage.
    clone = cm.clone_path_for(REPO)
    clone.parent.mkdir(parents=True)
    _run(["clone", "--ref-format=files", str(local_origin), str(clone)], cwd=tmp_path)
    assert _ref_format(clone) == "files"
    _add_case_clash(local_origin)

    lines: list[str] = []
    assert cm.ensure_clone(REPO, None, lines.append, ref="devel") == clone

    assert any(cm._CASE_CLASH_MARKER in line for line in lines)
    assert _ref_format(clone) == "reftable"
    assert {UPPER, LOWER, "devel", "other"} <= _remote_branches(clone)
    # The clone's origin is untouched.
    assert _run(["config", "--get", "remote.origin.url"], cwd=clone).strip() == str(local_origin)
    assert cm.checkout(clone, LOWER, lines.append)


# ── version detection ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "text, expected",
    [
        ("git version 2.50.1 (Apple Git-155)", (2, 50, 1)),
        ("git version 2.56.1", (2, 56, 1)),
        ("git version 2.45.0.windows.1", (2, 45, 0)),
        ("git version 2.46", (2, 46, 0)),
        ("not git", None),
    ],
)
def test_parse_git_version(text, expected):
    assert cm._parse_git_version(text) == expected


def test_git_version_none_when_git_missing(monkeypatch):
    def boom(*a, **k):
        raise FileNotFoundError("git")

    monkeypatch.setattr(cm.subprocess, "check_output", boom)
    assert cm.git_version() is None
    assert cm._clone_args() == []


def test_git_version_is_cached(monkeypatch):
    calls = []

    def fake(*a, **k):
        calls.append(a)
        return "git version 2.47.0\n"

    monkeypatch.setattr(cm.subprocess, "check_output", fake)
    assert cm.git_version() == (2, 47, 0)
    assert cm.git_version() == (2, 47, 0)
    assert len(calls) == 1


@pytest.mark.parametrize(
    "version, args",
    [
        ((2, 44, 9), []),
        ((2, 45, 0), ["--ref-format=reftable"]),
        ((2, 56, 1), ["--ref-format=reftable"]),
        (None, []),
    ],
)
def test_clone_args_by_version(monkeypatch, version, args):
    monkeypatch.setattr(cm, "git_version", lambda: version)
    assert cm._clone_args() == args


# ── fake git ─────────────────────────────────────────────────────────────


class FakeGit:
    """Stands in for ``clone_manager._git``: records each call and fails
    the ones a test lists, by the first argument(s)."""

    def __init__(self, fail=None):
        self.calls: list[list[str]] = []
        self.fail = fail or (lambda args, n: None)

    def __call__(self, args, cwd, on_line, token=None):
        self.calls.append(list(args))
        exc = self.fail(args, len(self.calls))
        if exc is not None:
            raise exc


def _clash():
    return cm.CaseClashError("git fetch --prune origin failed with exit code 1")


@pytest.fixture
def existing_clone(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_CLONE_ROOT", str(tmp_path))
    path = cm.clone_path_for(REPO)
    path.mkdir(parents=True)
    url = cm._https_url(REPO)
    monkeypatch.setattr(cm, "_git_capture", lambda args, cwd: url + "\n")
    return path


def _install(monkeypatch, fake, version):
    monkeypatch.setattr(cm, "_git", fake)
    monkeypatch.setattr(cm, "git_version", lambda: version)


def test_new_clone_passes_reftable_flag(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_CLONE_ROOT", str(tmp_path))
    fake = FakeGit()
    _install(monkeypatch, fake, (2, 50, 1))
    cm.ensure_clone(REPO, None, lambda line: None)
    assert fake.calls[0][:3] == ["clone", "--quiet", "--ref-format=reftable"]


def test_new_clone_on_old_git_is_unchanged(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_CLONE_ROOT", str(tmp_path))
    fake = FakeGit()
    _install(monkeypatch, fake, (2, 39, 5))
    cm.ensure_clone(REPO, None, lambda line: None)
    assert fake.calls == [["clone", "--quiet", cm._https_url(REPO), str(cm.clone_path_for(REPO))]]


def test_clone_into_passes_reftable_flag(tmp_path, monkeypatch):
    fake = FakeGit()
    _install(monkeypatch, fake, (2, 45, 0))
    cm.clone_into(REPO, tmp_path / "x", None, lambda line: None)
    assert "--ref-format=reftable" in fake.calls[0]


def test_plain_fetch_needs_no_recovery(existing_clone, monkeypatch):
    fake = FakeGit()
    _install(monkeypatch, fake, (2, 56, 1))
    cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    assert fake.calls == [["fetch", "--prune", "origin"]]


def test_case_clash_migrates_then_refetches(existing_clone, monkeypatch):
    fake = FakeGit(lambda args, n: _clash() if n == 1 else None)
    _install(monkeypatch, fake, (2, 56, 1))
    lines: list[str] = []
    cm.ensure_clone(REPO, None, lines.append, ref="devel")
    assert fake.calls == [
        ["fetch", "--prune", "origin"],
        ["refs", "migrate", "--ref-format=reftable"],
        ["fetch", "--prune", "origin"],
    ]
    assert any("reftable" in line for line in lines)


def test_other_fetch_errors_are_not_treated_as_a_clash(existing_clone, monkeypatch):
    fake = FakeGit(lambda args, n: cm.CloneError("network down"))
    _install(monkeypatch, fake, (2, 56, 1))
    with pytest.raises(cm.CloneError, match="network down"):
        cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    assert fake.calls == [["fetch", "--prune", "origin"]]


def test_git_2_46_drops_reflogs_before_migrating(existing_clone, monkeypatch, tmp_path):
    git_dir = tmp_path / "gitdir"
    (git_dir / "logs" / "refs").mkdir(parents=True)
    monkeypatch.setattr(cm, "_git_capture", lambda args, cwd: (
        f"{git_dir}\n" if args[0] == "rev-parse" else cm._https_url(REPO) + "\n"
    ))
    fake = FakeGit(lambda args, n: _clash() if n == 1 else None)
    _install(monkeypatch, fake, (2, 46, 2))
    cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    assert not (git_dir / "logs").exists()
    assert ["refs", "migrate", "--ref-format=reftable"] in fake.calls


def test_git_2_48_keeps_reflogs(existing_clone, monkeypatch, tmp_path):
    called = []
    monkeypatch.setattr(cm, "_drop_reflogs", lambda path, on_line: called.append(path))
    fake = FakeGit(lambda args, n: _clash() if n == 1 else None)
    _install(monkeypatch, fake, (2, 48, 0))
    cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    assert called == []


def test_git_too_old_to_migrate_fetches_needed_branches(existing_clone, monkeypatch):
    fake = FakeGit(lambda args, n: _clash() if n == 1 else None)
    _install(monkeypatch, fake, (2, 45, 3))
    cm.ensure_clone(REPO, None, lambda line: None, ref="feat/x")
    assert fake.calls == [
        ["fetch", "--prune", "origin"],
        [
            "fetch", "--tags", "origin",
            "+refs/heads/devel:refs/remotes/origin/devel",
            "+refs/heads/feat/x:refs/remotes/origin/feat/x",
        ],
    ]


def test_failed_migration_falls_back_to_needed_branches(existing_clone, monkeypatch):
    def fail(args, n):
        if args[0] == "refs":
            return cm.CloneError("git refs migrate failed with exit code 1")
        return _clash() if n == 1 else None

    fake = FakeGit(fail)
    _install(monkeypatch, fake, (2, 56, 1))
    cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    assert fake.calls[-1] == [
        "fetch", "--tags", "origin", "+refs/heads/devel:refs/remotes/origin/devel",
    ]


def test_clash_after_migration_falls_back_to_needed_branches(existing_clone, monkeypatch):
    fake = FakeGit(lambda args, n: _clash() if args == ["fetch", "--prune", "origin"] else None)
    _install(monkeypatch, fake, (2, 56, 1))
    cm.ensure_clone(REPO, None, lambda line: None)
    assert fake.calls[-1][:3] == ["fetch", "--tags", "origin"]


def test_ref_that_is_not_a_branch_is_fetched_on_its_own(existing_clone, monkeypatch):
    def fail(args, n):
        if args == ["fetch", "--prune", "origin"]:
            return _clash()
        if any("v0.19.1.0" in a for a in args[3:]) and args[1] == "--tags":
            return cm.CloneError("couldn't find remote ref")
        return None

    fake = FakeGit(fail)
    _install(monkeypatch, fake, (2, 44, 0))
    cm.ensure_clone(REPO, None, lambda line: None, ref="v0.19.1.0")
    assert fake.calls[-2:] == [
        ["fetch", "--tags", "origin", "+refs/heads/devel:refs/remotes/origin/devel"],
        ["fetch", "origin", "v0.19.1.0"],
    ]


def test_clear_message_when_nothing_works(existing_clone, monkeypatch):
    def fail(args, n):
        if args[0] == "fetch":
            return _clash() if args[1] == "--prune" else cm.CloneError("fetch failed")
        return None

    fake = FakeGit(fail)
    _install(monkeypatch, fake, (2, 52, 0))
    with pytest.raises(cm.CloneError) as exc:
        cm.ensure_clone(REPO, None, lambda line: None, ref="devel")
    msg = str(exc.value)
    assert "differ only in upper/lower case" in msg
    assert "2.46 or later" in msg
    assert str(existing_clone) in msg


# ── classifying git's output ─────────────────────────────────────────────


class _FakeProc:
    def __init__(self, lines, code):
        self.stdout = iter(line + "\n" for line in lines)
        self._code = code

    def wait(self):
        return self._code


def test_git_raises_case_clash_error_on_gits_wording(monkeypatch):
    out = [
        "error: You're on a case-insensitive filesystem, and the remote you are",
        "trying to fetch from has references that only differ in casing. It",
        " ! [new branch]      models/ego/testing -> origin/models/ego/testing  (unable to update local ref)",
    ]
    monkeypatch.setattr(cm.subprocess, "Popen", lambda *a, **k: _FakeProc(out, 1))
    with pytest.raises(cm.CaseClashError):
        cm._git(["fetch", "--prune", "origin"], cwd=None, on_line=lambda line: None)


def test_git_raises_plain_clone_error_otherwise(monkeypatch):
    monkeypatch.setattr(
        cm.subprocess, "Popen", lambda *a, **k: _FakeProc(["fatal: unable to access"], 128)
    )
    with pytest.raises(cm.CloneError) as exc:
        cm._git(["fetch", "--prune", "origin"], cwd=None, on_line=lambda line: None)
    assert not isinstance(exc.value, cm.CaseClashError)
