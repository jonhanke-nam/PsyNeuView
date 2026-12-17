"""Start-up work the start no longer waits for, and the times it now records (#842).

- Checkouts set to pull on launch that are **not** in use are pulled alongside
  the start; only those in use are pulled before PsyNeuLink loads.
- An update that really installs reports a ``pnl-install`` phase of its own,
  so the Mac app can tell a long install from a quick check
  (PsyNeuView-MacApp#143), and the old log line stays for it.
- The install job's step times, the import check included, reach the server
  log, which the Mac app keeps as the launch log.
"""

import logging
import threading

import pytest

from app.services import checkout_updates, pnl_updates, startup_phases

DEVEL = {
    "version": "0.20.2.0+260.g7a86e22", "source": "github", "branch": "devel",
    "repo": "PrincetonUniversity/PsyNeuLink", "commit": "7a86e22", "path": "/x/sources/PsyNeuLink-PrincetonUniversity",
}


def _entry(path, in_use):
    return {"path": path, "pull_on_launch": True, "is_checkout": True, "in_use": in_use, "kind": "local"}


class TestPullOnLaunch:
    @pytest.fixture
    def pulled(self, monkeypatch):
        seen = []
        monkeypatch.setattr(
            checkout_updates, "list_checkouts",
            lambda **k: [_entry("/in-use", True), _entry("/other", False)])
        monkeypatch.setattr(
            checkout_updates, "pull",
            lambda path, **k: seen.append(path) or {"outcome": "up_to_date", "path": path})
        return seen

    def test_all_by_default(self, pulled):
        checkout_updates.pull_on_launch()
        assert pulled == ["/in-use", "/other"]

    def test_only_those_in_use(self, pulled):
        checkout_updates.pull_on_launch(in_use=True)
        assert pulled == ["/in-use"]

    def test_the_others_on_a_thread_of_their_own(self, pulled):
        thread = checkout_updates.pull_others_in_background()
        thread.join(timeout=5)
        assert thread.name == "pull-checkouts-at-start"
        assert pulled == ["/other"]

    def test_a_failing_background_pull_never_raises(self, monkeypatch):
        def boom(**k):
            raise RuntimeError("no network")
        monkeypatch.setattr(checkout_updates, "list_checkouts", boom)
        checkout_updates.pull_others_in_background().join(timeout=5)


class _Job:
    def __init__(self, status, log):
        self.id, self.status, self.log = "job1", status, list(log)


class _Manager:
    def __init__(self, status="succeeded", log=()):
        self.status, self.log = status, log

    def start(self, *a, **k):
        return _Job(self.status, self.log)


@pytest.fixture
def start_with_ready_update(monkeypatch, tmp_path, capsys):
    """run_at_start as on a start with an update ready, every outside call faked."""
    monkeypatch.setattr(pnl_updates, "checks_enabled", lambda: True)
    monkeypatch.setattr(pnl_updates, "should_install_at_start", lambda *a: True)
    monkeypatch.setattr(pnl_updates, "_scheduler", object())  # don't start the timer
    from app.services import github_access, install_manager, settings_info

    monkeypatch.setattr(github_access, "enabled", lambda: True)
    monkeypatch.setattr(settings_info, "get_psyneulink_info", lambda: DEVEL)
    calls = {"in_use": [], "background": 0}
    monkeypatch.setattr(
        checkout_updates, "pull_on_launch", lambda **k: calls["in_use"].append(k.get("in_use")) or [])

    def background(**k):
        calls["background"] += 1
        return threading.Thread(target=lambda: None)
    monkeypatch.setattr(checkout_updates, "pull_others_in_background", background)
    real = pnl_updates.install_ready_update

    def real_with_tmp_state(m, info=None):
        return real(m, info=info, after_info=lambda: DEVEL, config_file=tmp_path / "config.json")

    def go(manager):
        monkeypatch.setattr(install_manager, "get_install_manager", lambda: manager)
        monkeypatch.setattr(pnl_updates, "install_ready_update", real_with_tmp_state)
        outcome = pnl_updates.run_at_start()
        return outcome, capsys.readouterr().out, calls

    return go


class TestStartWithAnUpdate:
    def test_a_real_install_has_a_phase_of_its_own_and_keeps_the_old_line(self, start_with_ready_update, caplog):
        with caplog.at_level(logging.INFO, logger="app.services.pnl_updates"):
            outcome, stdout, _ = start_with_ready_update(_Manager("succeeded"))
        assert outcome["install"] == "installed"
        lines = [line for line in stdout.splitlines() if line.startswith("PNV-START pnl-install")]
        assert lines[0].startswith("PNV-START pnl-install begin detail=PrincetonUniversity")
        assert lines[1].startswith("PNV-START pnl-install end elapsed=")
        assert "pnl_updates: installing the ready update before starting" in caplog.text

    def test_a_failed_install_ends_its_phase_as_failed(self, start_with_ready_update):
        outcome, stdout, _ = start_with_ready_update(_Manager("failed", ["boom"]))
        assert outcome["install"] == "failed"
        end = [line for line in stdout.splitlines() if line.startswith("PNV-START pnl-install end")]
        assert "detail=failed" in end[0]

    def test_only_checkouts_in_use_are_waited_for(self, start_with_ready_update):
        _, _, calls = start_with_ready_update(_Manager("succeeded"))
        assert calls["in_use"] == [True]
        assert calls["background"] == 1

    def test_the_install_steps_reach_the_server_log(self, start_with_ready_update, caplog):
        log = ["Switching…", "✓ clone/fetch in 1.2s", "✓ checkout devel in 0.4s", "Total: 1.7s",
               "✓ check that a fresh Python imports PsyNeuLink in 3.1s"]
        with caplog.at_level(logging.INFO, logger="app.services.pnl_updates"):
            start_with_ready_update(_Manager("succeeded", log))
        for step in log[1:]:
            assert f"install step: {step}" in caplog.text
        assert "Switching" not in caplog.text


def test_the_pnl_install_phase_has_a_plain_name():
    assert startup_phases.HUMAN_NAMES["pnl-install"]


def test_the_import_check_is_timed_in_the_job_log(monkeypatch):
    from app.services import install_manager, managed_layouts

    monkeypatch.setattr(managed_layouts, "fixed_by_env", lambda: False)
    monkeypatch.setattr(managed_layouts, "clear_leftover_packages_here", lambda: None)
    monkeypatch.setattr(install_manager, "psyneulink_import_problem", lambda: None)
    manager = install_manager.InstallManager()
    job = install_manager.InstallJob.__new__(install_manager.InstallJob)
    job.log = []
    monkeypatch.setattr(manager, "_append", lambda j, line: j.log.append(line))
    assert manager._environment_ok_after_install(job) is True
    assert job.log[-1].startswith("✓ check that a fresh Python imports PsyNeuLink in ")
