"""A run that never finishes is stopped, and the next run works (#681).

On Stroop — Basic, a trial whose inputs are all zero never ends: the
``decision`` DDM has no noise and, with equal inputs, no drift, so it never
reaches its threshold. It used to hold the model engine for ever. Now the run
time limit stops it and says why, Stop ends it at once, and either way the
next run gets a fresh engine. No worker is left behind, and (on macOS) no
crash report is made.
"""

import sys
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import app_settings, run_time_limit, sandbox

client = TestClient(app)

STROOP = Path(__file__).resolve().parent.parent / "reference_models" / "stroop_reference_basic.py"
ONE = {"color_input": [[1, 0]], "word_input": [[1, 0]], "task_input": [[1, 0]]}
# A good trial, then the all-zero trial "+ Add trial" used to append.
WITH_ZERO = {k: [v[0], [0, 0]] for k, v in ONE.items()}
REPORTS = Path.home() / "Library" / "Logs" / "DiagnosticReports"


@pytest.fixture(autouse=True, scope="module")
def _workers_end_with_the_module():
    """Every worker this module started is ended, cleanly, before it ends."""
    yield
    sandbox.shutdown_workers()


@pytest.fixture
def no_new_crash_reports():
    """A Stop or a time limit leaves no Python crash report behind (macOS)."""
    before = set(REPORTS.glob("Python-*.ips")) if sys.platform == "darwin" else set()
    yield
    if sys.platform == "darwin":
        assert set(REPORTS.glob("Python-*.ips")) - before == set()


def _run(inputs, **extra):
    return client.post("/api/model/run", json={
        "file_path": str(STROOP), "composition_name": "stroop_model", "inputs": inputs, **extra})


def test_the_time_limit_stops_a_run_that_never_ends_and_says_why(monkeypatch, no_new_crash_reports):
    assert _run(ONE).status_code == 200  # warm, and the model is fine
    monkeypatch.setenv(run_time_limit.RUN_ENV, "5")
    started = time.time()
    r = _run(WITH_ZERO)
    assert time.time() - started < 30
    assert r.status_code == 422, r.text
    detail = r.json()["detail"]
    assert detail["run_stopped"] == "time"
    assert (detail["trial"], detail["total"]) == (2, 2)
    text = detail["message"]
    assert text.startswith("Stopped at the 5-second limit for a run, during trial 2 of 2; 1 of 2 trials finished.")  # #882
    assert "Every input on trial 2 is zero" in text
    assert "'decision' (a DDM)" in text and "threshold of 100" in text
    # The trial that finished is kept.
    assert [p["trial"] for p in detail["partialResults"]] == [0]
    # The next run gets a fresh engine, and works.
    monkeypatch.delenv(run_time_limit.RUN_ENV)
    r = _run(ONE)
    assert r.status_code == 200, r.text


def test_stop_ends_a_run_at_once_and_the_next_run_works(no_new_crash_reports):
    answer = {}
    runner = threading.Thread(target=lambda: answer.setdefault("r", _run({k: [[0, 0]] for k in ONE})))
    runner.start()
    waited = threading.Event()
    deadline = time.time() + 60
    while not sandbox.run_in_progress() and time.time() < deadline:
        waited.wait(0.05)
    assert sandbox.run_in_progress()
    started = time.time()
    assert client.post("/api/model/stop-run").json() == {"stopped": True}
    runner.join(timeout=30)
    assert not runner.is_alive()
    assert time.time() - started < 10
    r = answer["r"]
    assert r.status_code == 409, r.text
    assert r.json()["detail"]["run_stopped"] == "stopped"
    assert r.json()["detail"]["message"] == "The run was stopped during trial 1 of 1."
    assert _run(ONE).status_code == 200
    assert client.post("/api/model/stop-run").json() == {"stopped": False}


def test_the_limit_is_a_setting_with_bounds():
    r = client.get("/api/settings/run-time-limit")
    assert r.json()["seconds"] == app_settings.RUN_LIMIT_DEFAULT_SECONDS == 120
    assert client.post("/api/settings/run-time-limit", json={"seconds": 4}).status_code == 400
    r = client.post("/api/settings/run-time-limit", json={"seconds": 30})
    assert r.status_code == 200 and r.json()["seconds"] == 30
    assert run_time_limit.run_seconds() == 30


def test_the_likely_cause_reads_plainly():
    waits = [{"name": "decision", "kind": "DDM", "threshold": 100.0, "noise": 0.0}]
    cause = run_time_limit.likely_cause(waits, {"a": [[1], [0, 0]], "b": [[1], [[0], [0]]]}, 1)
    assert cause.startswith("Every input on trial 2 is zero.")
    assert "With no noise" in cause
    assert run_time_limit.likely_cause([], {"a": [[1]]}, 0) is None
