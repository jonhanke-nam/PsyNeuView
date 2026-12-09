"""A model worker that crashes is never silent (#684).

A worker that dies from a crash signal is recorded, answered in plain words,
restarted, and listed in the diagnostics (``/api/settings/info``'s
``engine_crashes``). A worker PsyNeuView ends itself (SIGKILL, SIGTERM) is not
a crash.

The tests that make a real worker crash run on Linux only: on macOS a crash
makes the system write a crash report and may show "Python quit
unexpectedly", which must never happen on a developer's machine (the crash
guard in tests/crash_guard.py would fail the run). On macOS the same paths
are covered with a stand-in process.
"""

from __future__ import annotations

import json
import signal
import sys

import pytest

from app.services import activity_log, sandbox, worker_crashes
from tests.test_assistant_runner_guard import client, load, st  # noqa: F401  (st is a fixture)

CRASHES = "import os, signal\nos.kill(os.getpid(), signal.SIGSEGV)\n"
FINE = "import psyneulink as pnl\ncomp = pnl.Composition(name='fine')\n"
on_linux = pytest.mark.skipif(not sys.platform.startswith("linux"),
                              reason="a real crash runs on Linux only: never a crash report on a Mac (#684)")


@pytest.fixture(autouse=True)
def _fresh(monkeypatch, tmp_path):
    monkeypatch.setenv(activity_log.ACTIVITY_LOG_DIR_ENV, str(tmp_path / "activity"))
    worker_crashes.clear()
    yield
    worker_crashes.clear()


# ── what counts as a crash, and the words ───────────────────────────────


@pytest.mark.parametrize("sig", ["SIGSEGV", "SIGBUS", "SIGILL", "SIGFPE", "SIGABRT"])
def test_a_crash_signal_is_a_crash(sig):
    assert worker_crashes.crash_signal(-getattr(signal, sig)) == getattr(signal, sig)


@pytest.mark.parametrize("code", [0, 1, 2, None, -signal.SIGKILL, -signal.SIGTERM, -signal.SIGINT])
def test_an_ordinary_end_or_one_we_asked_for_is_not(code):
    assert worker_crashes.crash_signal(code) is None
    assert worker_crashes.record(code, task="run", worker="Warm worker") is None
    assert worker_crashes.recent() == []


def test_a_crash_is_recorded_said_plainly_and_logged():
    entry = worker_crashes.record(-signal.SIGSEGV, task="run", worker="Pool worker",
                                  model="/Users/someone/Models/stroop.py", pid=42)
    assert entry["signal_name"] == "SIGSEGV" and entry["model"] == "stroop.py"  # never the path
    text = entry["message"]
    assert "The model engine stopped unexpectedly while running the model" in text
    assert "segmentation fault" in text and "restarted" in text and "Report a Problem" in text
    assert "Traceback" not in text and "SIGSEGV" not in text
    assert worker_crashes.recent() == [entry]
    answer = worker_crashes.answer(entry)
    assert answer["error"] == text and answer["engine_crash"]["signal"] == signal.SIGSEGV
    kept = activity_log.read()
    lines = json.dumps(kept)
    assert worker_crashes.ACTIVITY_KIND in lines and "segmentation fault" in lines


def test_only_the_newest_are_kept():
    for _ in range(worker_crashes.KEEP + 5):
        worker_crashes.record(-signal.SIGABRT, task="run", worker="w")
    assert len(worker_crashes.recent()) == worker_crashes.KEEP


def test_a_fork_server_status_is_read():
    # A raw wait status for "killed by SIGSEGV" is the signal number itself.
    assert worker_crashes.returncode_from_wait_status(signal.SIGSEGV) == -signal.SIGSEGV
    assert worker_crashes.returncode_from_wait_status(0) == 0
    assert worker_crashes.returncode_from_wait_status(None) is None
    assert sandbox._done_status("###PSYNEUVIEW_CHILD_DONE### 11") == 11
    assert sandbox._done_status("###PSYNEUVIEW_CHILD_DONE###") is None


def test_the_diagnostics_list_the_crashes():
    worker_crashes.record(-signal.SIGSEGV, task="learn", worker="Learn worker", model="m.py")
    info = client.get("/api/settings/info").json()
    assert [c["signal_name"] for c in info["engine_crashes"]] == ["SIGSEGV"]
    assert info["engine_crashes"][0]["task"] == "learn"


# ── the warm worker: a stand-in process that died from a signal ─────────


class _Dead:
    pid = 4242
    returncode = -signal.SIGSEGV

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        return self.returncode


def test_the_warm_worker_says_a_crash_and_restarts(monkeypatch):
    worker = sandbox.WarmWorker.__new__(sandbox.WarmWorker)
    worker._proc = _Dead()
    restarted = []
    monkeypatch.setattr(worker, "_restart", lambda: restarted.append(True))
    out = worker._died("run", {"file_path": "/x/model.py"}, "Worker process died during execution")
    assert restarted == [True]
    assert "stopped unexpectedly" in out["error"] and out["engine_crash"]["model"] == "model.py"


def test_the_warm_worker_keeps_its_words_for_an_ordinary_end(monkeypatch):
    worker = sandbox.WarmWorker.__new__(sandbox.WarmWorker)
    worker._proc = _Dead()
    worker._proc.returncode = -signal.SIGKILL
    monkeypatch.setattr(worker, "_restart", lambda: None)
    assert worker._died("run", {}, "Worker closed connection") == {"error": "Worker closed connection"}
    assert worker_crashes.recent() == []


# ── a real crash, every way a task runs (Linux) ─────────────────────────


def _crash_then_fine(folder) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    bad, ok = folder / "crashes.py", folder / "fine.py"
    bad.write_text(CRASHES + FINE)
    ok.write_text(FINE)
    r = load(bad)
    assert r.status_code == 500 and r.json()["reason"] == "engine_crash", r.text[:1000]
    assert r.json()["detail"].startswith("The model engine stopped unexpectedly while opening the model")
    assert [c["signal_name"] for c in worker_crashes.recent()] == ["SIGSEGV"]
    # Restarted: the next model opens as usual.
    assert load(ok).status_code == 200, load(ok).text[:500]


@on_linux
def test_the_warm_worker_crashes_and_recovers(tmp_path):
    _crash_then_fine(tmp_path / "Own")


@on_linux
@pytest.mark.parametrize("mode", ["fork", "pool"])
def test_a_fresh_process_per_task_crashes_and_recovers(st, mode):  # noqa: F811
    from tests.test_assistant_runner_guard import every_run_on_the_safe_path
    every_run_on_the_safe_path()
    st["monkeypatch"].setenv("PSYNEUVIEW_WORKER_ISOLATION", mode)
    _crash_then_fine(st["tmp"] / "Own")


@on_linux
def test_the_one_shot_fallback_says_a_crash(tmp_path):
    model = tmp_path / "crashes.py"
    model.write_text(CRASHES + FINE)
    out = sandbox._run_cold("introspect", {"file_path": str(model)}, 60)
    assert "stopped unexpectedly" in out["error"] and out["engine_crash"]["signal_name"] == "SIGSEGV"


def test_nothing_dumps_a_running_model_s_stack():
    """faulthandler's watchdog (``dump_traceback_later``) and in-process
    stack dumps of other threads read a running model's frames without
    pausing it, which can crash CPython 3.12 and 3.13 (#684). Time limits end the
    worker from outside instead. Checked in the app, the tests and the
    scripts; ``faulthandler.enable()`` alone (a dump after a crash) is fine."""
    from pathlib import Path
    backend = Path(__file__).resolve().parents[1]
    me = Path(__file__).resolve()
    banned = ("dump_traceback_later", "faulthandler.dump_traceback(", "sys._current_frames", "faulthandler_timeout")
    files = [*(backend / "app").rglob("*.py"), *(backend / "tests").rglob("*.py"),
             *(backend.parent / "scripts").rglob("*.py"), backend / "pyproject.toml"]
    found = [f"{p.name}: {b}" for p in files if p.resolve() != me and p.is_file()
             for b in banned if b in p.read_text(encoding="utf-8", errors="replace")]
    assert found == []
