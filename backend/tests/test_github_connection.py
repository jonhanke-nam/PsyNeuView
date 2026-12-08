"""Settings ▸ General ▸ GitHub ▸ Connect to GitHub (#639).

With the switch off, nothing PsyNeuView does reaches GitHub. A network guard
replaces the socket layer's name lookup and git's process start for each
test: a lookup of a GitHub host, or a git command that would talk to a
remote, is recorded and refused. Every feature on the inventory in
docs/github-connection.md is then driven with the switch off, and the guard
must have seen nothing.

The last tests turn the switch on and check that the guard *does* see the
same features reach GitHub, so a guard that caught nothing can't pass.
"""

from __future__ import annotations

import json
import socket
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import (
    branch_lookup,
    checkout_updates,
    clone_manager,
    github_access,
    github_auth,
    github_files,
    pnl_freshness,
    pnl_updates,
    running_from,
)
from app.services.app_config import CONFIG_ENV

_client = TestClient(app)

#: git commands that talk to a remote.
_NETWORK_GIT = {"clone", "fetch", "pull", "push", "ls-remote"}


class NetworkGuard:
    """Records, and refuses, every attempt to reach GitHub."""

    def __init__(self):
        self.attempts: list[str] = []

    def lookup(self, real):
        def guarded(host, *args, **kwargs):
            if isinstance(host, (bytes, bytearray)):
                host = host.decode()
            if host and ("github.com" in host or "githubusercontent.com" in host):
                self.attempts.append(f"lookup {host}")
                raise socket.gaierror(f"network guard: {host} is off limits in this test")
            return real(host, *args, **kwargs)

        return guarded

    def popen(self, real):
        guard = self

        class GuardedPopen(real):
            def __init__(self, args, *a, **kw):
                argv = [str(x) for x in (args if isinstance(args, (list, tuple)) else [args])]
                verbs = [x for x in argv[1:] if not x.startswith("-")]
                is_git = bool(argv) and Path(argv[0]).name == "git"
                if is_git and verbs and verbs[0] in _NETWORK_GIT:
                    guard.attempts.append(" ".join(argv))
                    argv = ["git", "--version"]  # harmless; the attempt is what counts
                    args = argv
                elif not is_git and any("github.com" in x for x in argv):
                    guard.attempts.append(" ".join(argv))
                    args = ["git", "--version"]
                super().__init__(args, *a, **kw)

        return GuardedPopen


@pytest.fixture
def guard(monkeypatch):
    g = NetworkGuard()
    monkeypatch.setattr(socket, "getaddrinfo", g.lookup(socket.getaddrinfo))
    monkeypatch.setattr(subprocess, "Popen", g.popen(subprocess.Popen))
    return g


@pytest.fixture(autouse=True)
def _isolated(monkeypatch, tmp_path):
    monkeypatch.setenv(CONFIG_ENV, str(tmp_path / "config.json"))
    monkeypatch.setenv("PSYNEUVIEW_CLONE_ROOT", str(tmp_path / "sources"))
    branch_lookup.clear_cache()
    github_files.clear_cache()
    github_auth.clear()
    yield
    github_auth.clear()


@pytest.fixture
def github_off():
    github_access.set_enabled(False)


def _git(cwd: Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True)


@pytest.fixture
def checkout_tracking_github(tmp_path) -> Path:
    """A git checkout whose branch tracks a remote on GitHub (never fetched)."""
    repo = tmp_path / "checkout"
    repo.mkdir()
    _git(repo, "init", "-q", "-b", "devel")
    _git(repo, "-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "start")
    _git(repo, "remote", "add", "origin", "https://github.com/example/PsyNeuLink.git")
    _git(repo, "update-ref", "refs/remotes/origin/devel", "HEAD")
    _git(repo, "config", "branch.devel.remote", "origin")
    _git(repo, "config", "branch.devel.merge", "refs/heads/devel")
    return repo


# ── The setting ───────────────────────────────────────────────────────


def test_on_by_default():
    assert github_access.enabled() is True
    body = _client.get("/api/settings/github").json()
    assert body["enabled"] is True
    assert body["setting"] == "Settings ▸ General ▸ GitHub ▸ Connect to GitHub"


def test_turn_off_and_on_is_remembered(tmp_path):
    assert _client.post("/api/settings/github", json={"enabled": False}).json()["enabled"] is False
    assert json.loads((tmp_path / "config.json").read_text())["github"] == {"enabled": False}
    assert github_access.enabled() is False
    assert _client.post("/api/settings/github", json={"enabled": True}).json()["enabled"] is True


def test_a_malformed_value_reads_as_on(tmp_path):
    (tmp_path / "config.json").write_text(json.dumps({"github": {"enabled": "no"}}))
    assert github_access.enabled() is True


def test_the_message_says_how_to_turn_it_on():
    assert github_access.OFF_MESSAGE == (
        "GitHub is turned off. To use it, turn on Settings ▸ General ▸ GitHub ▸ Connect to GitHub."
    )


# ── Off: nothing reaches GitHub ───────────────────────────────────────


def test_open_from_github_is_refused_without_a_request(guard, github_off):
    for url in (
        "/api/model/github/tree?repo=PrincetonUniversity/PsyNeuLink&ref=devel",
        "/api/model/github/file?repo=PrincetonUniversity/PsyNeuLink&ref=devel&path=a.py",
    ):
        r = _client.get(url)
        assert r.status_code == 409, url
        assert r.json()["detail"] == {"reason": "github_off", "message": github_access.OFF_MESSAGE}
    assert guard.attempts == []


def test_branch_list_is_refused_without_a_request(guard, github_off):
    with pytest.raises(branch_lookup.BranchLookupError) as e:
        branch_lookup.list_branches("PrincetonUniversity/PsyNeuLink")
    assert e.value.reason == "github_off"
    assert guard.attempts == []


def test_freshness_is_not_checked(guard, github_off):
    fresh = pnl_freshness.check(repo="PrincetonUniversity/PsyNeuLink", branch="devel", version=None, commit="abc1234")
    assert fresh["status"] == "unknown"
    assert fresh["github_off"] is True
    assert fresh["detail"] == github_access.OFF_MESSAGE
    assert guard.attempts == []


def test_no_token_is_checked_with_github(guard, github_off, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_GITHUB_TOKEN", "a-token")
    auth = github_auth.refresh()
    assert auth.authenticated is False
    assert guard.attempts == []


def test_no_copy_of_psyneulink_is_downloaded(guard, github_off, tmp_path):
    with pytest.raises(clone_manager.GitHubOffError):
        clone_manager.ensure_clone("PrincetonUniversity/PsyNeuLink", None, lambda _: None, ref="devel")
    with pytest.raises(clone_manager.GitHubOffError):
        clone_manager.clone_into("PrincetonUniversity/PsyNeuLink", tmp_path / "new", None, lambda _: None)
    assert guard.attempts == []


def test_an_existing_copy_is_used_without_a_refresh(guard, github_off, checkout_tracking_github, monkeypatch):
    """A GitHub source copied before is switched to from that copy; a branch
    the copy doesn't have is refused in the same words."""
    repo = "example/PsyNeuLink"
    target = clone_manager.clone_path_for(repo)
    target.parent.mkdir(parents=True)
    checkout_tracking_github.rename(target)
    _git(target, "remote", "set-url", "origin", "https://github.com/example/PsyNeuLink.git")
    lines: list[str] = []
    assert clone_manager.ensure_clone(repo, None, lines.append, ref="devel") == target
    assert any("GitHub is turned off" in line for line in lines)
    with pytest.raises(clone_manager.GitHubOffError) as e:
        clone_manager.ensure_clone(repo, None, lines.append, ref="not-here")
    assert github_access.OFF_MESSAGE in str(e.value)
    assert guard.attempts == []


def test_installing_from_github_is_refused_before_a_job_starts(guard, github_off, monkeypatch):
    from app.api import routes as api_routes

    # TestClient's host is "testclient", not loopback.
    monkeypatch.setattr(api_routes, "_is_loopback", lambda request: True)
    r = _client.post("/api/settings/install", json={"source": "github", "ref": "devel"})
    assert r.status_code == 409
    assert r.json()["detail"]["reason"] == "github_off"
    r = _client.post(
        "/api/settings/install",
        json={"source": "local", "path": "/tmp/pnv-nowhere", "download_repo": "a/b", "download_ref": "devel"},
    )
    assert r.status_code == 409
    assert guard.attempts == []


def test_checkouts_tracking_github_are_not_fetched(guard, github_off, checkout_tracking_github):
    result = checkout_updates.check(checkout_tracking_github)
    assert result["github_off"] is True
    assert result["detail"].startswith(github_access.OFF_MESSAGE)
    pulled = checkout_updates.pull(checkout_tracking_github)
    assert pulled["outcome"] == "refused"
    assert github_access.OFF_MESSAGE in pulled["detail"]
    assert guard.attempts == []


def test_check_now_for_psyneuview_itself_is_not_fetched(guard, github_off, checkout_tracking_github):
    result = running_from.fetch(root=checkout_tracking_github)
    assert result["fetched"] is False
    assert result["github_off"] is True
    assert result["fetch_error"] == github_access.OFF_MESSAGE
    assert guard.attempts == []


def test_a_ready_update_is_not_installed_at_start(guard, github_off, monkeypatch):
    monkeypatch.setattr(pnl_updates, "checks_enabled", lambda: True)
    monkeypatch.setattr(pnl_updates, "should_install_at_start", lambda *a: True)
    monkeypatch.setattr(pnl_updates, "install_ready_update", lambda *a, **k: pytest.fail("installed"))
    monkeypatch.setattr(checkout_updates, "pull_on_launch", lambda **k: [])
    monkeypatch.setattr(pnl_updates, "_scheduler", object())  # don't start the timer
    import app.services.settings_info as settings_info

    monkeypatch.setattr(settings_info, "get_psyneulink_info", lambda: {"source": "github"})
    outcome = pnl_updates.run_at_start()
    assert outcome["install"] == "skipped"
    assert outcome["detail"] == "GitHub is turned off"
    assert guard.attempts == []


# ── On: the guard sees the same features reach GitHub ─────────────────


def test_guard_catches_freshness_when_on(guard):
    fresh = pnl_freshness.check(repo="PrincetonUniversity/PsyNeuLink", branch="devel", version=None, commit="abc1234")
    assert fresh["status"] == "unknown" and not fresh.get("github_off")
    assert guard.attempts == ["lookup api.github.com"]


def test_guard_catches_open_from_github_when_on(guard):
    r = _client.get("/api/model/github/tree?repo=PrincetonUniversity/PsyNeuLink&ref=devel")
    assert r.status_code == 502
    assert "lookup api.github.com" in guard.attempts


def test_guard_catches_a_checkout_fetch_when_on(guard, checkout_tracking_github):
    checkout_updates.check(checkout_tracking_github)
    assert any(a.startswith("git fetch") for a in guard.attempts)
