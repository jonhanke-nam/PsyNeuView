"""Stopping and time limits for Run and Learn (#882).

* Keep going gives a run in flight more time: its limit moves, and a run
  nobody answers for stops at its limit, keeping its finished trials, worded
  as a stop rather than a failure.
* A stopped run says whether its remaining trials can be run on their own
  (Run the rest): only when no node carries state from trial to trial.
* Learn has its own limit, "Stop learning after" (ten minutes by default).
  Stop learning, or the limit, asks the training to stop: it keeps the
  weights of the epochs that finished, and "Go back to the weights before
  this learning" undoes that.

Every model here is stopped within seconds by a short limit or a Stop.
"""

import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import app_settings, jobs, run_time_limit, sandbox
from app.services import trained_weights as tw

client = TestClient(app)

STROOP = Path(__file__).resolve().parent.parent / "reference_models" / "stroop_reference_basic.py"
ONE = {"color_input": [[1, 0]], "word_input": [[1, 0]], "task_input": [[1, 0]]}
STUCK = {k: [v[0], [0, 0]] for k, v in ONE.items()}  # trial 2 never ends
AUTODIFF = str(Path(__file__).parent.parent / "demos" / "autodiff_feedforward.py")


@pytest.fixture(autouse=True, scope="module")
def _workers_end_with_the_module():
    yield
    sandbox.shutdown_workers()


def _run(inputs, **extra):
    return client.post("/api/model/run", json={
        "file_path": str(STROOP), "composition_name": "stroop_model", "inputs": inputs, **extra})


# ── Words ───────────────────────────────────────────────────────────────

def test_a_limit_reads_as_a_length():
    assert run_time_limit.limit_words(120) == "2-minute"
    assert run_time_limit.limit_words(90) == "90-second"
    assert run_time_limit.limit_words(3600) == "1-hour"


def test_a_limit_stop_is_a_stop_not_a_failure():
    text = run_time_limit.time_limit_message(120, 3, 10, None, finished=2)
    assert text.startswith("Stopped at the 2-minute limit for a run, during trial 3 of 10; 2 of 10 trials finished.")
    assert "Settings ▸ General ▸ Running models" in text
    assert "fail" not in text.lower()


def test_run_the_rest_only_when_no_node_carries_state():
    assert run_time_limit.rest_of_run([], 2, 10) == {"from": 3, "total": 10, "safe": True, "why": None}
    rest = run_time_limit.rest_of_run([{"name": "memory", "why": "it accumulates from one trial to the next"}], 2, 10)
    assert rest["safe"] is False and rest["from"] == 3
    assert "'memory' carries its state" in rest["why"] and "run all 10 again" in rest["why"]
    # Nothing finished, or nothing left: nothing to offer.
    assert run_time_limit.rest_of_run([], 0, 10) is None
    assert run_time_limit.rest_of_run([], 10, 10) is None


def test_carried_state_names_integrators_not_plain_nodes():
    import psyneulink as pnl

    from app.services.sandbox_worker import _carried_state

    plain = pnl.Composition(pathways=[[pnl.TransferMechanism(name="a882"), pnl.TransferMechanism(name="b882")]])
    assert _carried_state(plain) == []
    integ = pnl.Composition(pathways=[[pnl.TransferMechanism(name="i882", integrator_mode=True)]])
    assert [c["name"] for c in _carried_state(integ)] == ["i882"]
    # A DDM that integrates starts each trial afresh (it resets at trial start).
    ddm = pnl.Composition(pathways=[[pnl.DDM(name="d882", function=pnl.DriftDiffusionIntegrator(threshold=1))]])
    assert _carried_state(ddm) == []


# ── Keep going ──────────────────────────────────────────────────────────

def test_keep_going_moves_a_runs_limit_and_an_unanswered_run_stops_there(monkeypatch):
    assert _run(ONE).status_code == 200  # warm
    assert client.post("/api/model/extend-run", json={}).json() == {"limit": None}  # no run going
    monkeypatch.setenv(run_time_limit.RUN_ENV, "5")
    answer = {}
    runner = threading.Thread(target=lambda: answer.setdefault("r", _run(STUCK, progress_id="p882")))
    started = time.time()
    runner.start()
    while not sandbox.run_in_progress() and time.time() < started + 60:
        threading.Event().wait(0.05)
    assert sandbox.run_in_progress()
    threading.Event().wait(0.5)
    assert client.post("/api/model/extend-run", json={"seconds": 4}).json() == {"limit": 9}
    assert client.get("/api/model/run/progress/p882").json()["limit"] == 9
    runner.join(timeout=60)
    elapsed = time.time() - started
    assert 8 <= elapsed < 40, elapsed
    detail = answer["r"].json()["detail"]
    assert answer["r"].status_code == 422
    assert detail["run_stopped"] == "time" and detail["time_limit"] == 9
    assert detail["message"].startswith("Stopped at the 9-second limit for a run, during trial 2 of 2; 1 of 2 trials finished.")
    assert [p["trial"] for p in detail["partialResults"]] == [0]  # the finished trial is kept
    assert detail["rest"]["from"] == 2 and isinstance(detail["rest"]["safe"], bool)
    # The next run starts from the setting again, not the extended limit.
    monkeypatch.delenv(run_time_limit.RUN_ENV)
    assert _run(ONE).status_code == 200


# ── Learn's limit, Stop learning, and going back ────────────────────────

def test_learn_has_its_own_limit_setting(tmp_path, monkeypatch):
    monkeypatch.setattr(app_settings, "app_config_path", lambda: tmp_path / "config.json")
    r = client.get("/api/settings/learn-time-limit").json()
    assert r["seconds"] == app_settings.LEARN_LIMIT_DEFAULT_SECONDS == 600
    assert client.post("/api/settings/learn-time-limit", json={"seconds": 5}).status_code == 400
    assert client.post("/api/settings/learn-time-limit", json={"seconds": 1200}).json()["seconds"] == 1200
    assert jobs.learn_seconds() == 1200
    # Run's limit is its own.
    assert app_settings.get_run_time_limit() == app_settings.RUN_LIMIT_DEFAULT_SECONDS


def _submit(epochs):
    r = client.post("/api/jobs", json={
        "kind": "learn", "file_path": AUTODIFF, "composition_name": "autodiff_comp",
        "inputs": {"input_layer": [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]]},
        "targets": {"output_layer": [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]]},
        "epochs": epochs, "learning_rate": 0.05})
    assert r.status_code == 200, r.text
    return r.json()["id"]


def _until(job_id, test, deadline_s=120):
    deadline = time.time() + deadline_s
    while time.time() < deadline:
        snap = client.get(f"/api/jobs/{job_id}").json()
        if test(snap):
            return snap
        threading.Event().wait(0.2)
    raise AssertionError(f"job {job_id}: {snap['status']}")


def _terminal(job_id):
    return _until(job_id, lambda s: s["status"] in jobs.TERMINAL_STATUSES)


@pytest.fixture
def fresh_weights():
    tw.session_weights.clear()
    yield
    tw.session_weights.clear()


def test_stop_learning_keeps_the_finished_epochs_weights_and_go_back_undoes_it(fresh_weights):
    job_id = _submit(100_000)
    _until(job_id, lambda s: len(s["progress"]) >= 3)
    assert client.delete(f"/api/jobs/{job_id}").status_code == 200
    snap = _terminal(job_id)
    assert snap["status"] == "done", snap.get("error")
    stopped = snap["result"]["stopped"]
    assert stopped["reason"] == "stopped" and stopped["epochs"] == 100_000
    assert stopped["epochsFinished"] >= 3
    weights = snap["result"]["weights"]
    assert weights["inUse"] == "learned" and weights["lastStopped"] and weights["canGoBack"]
    assert weights["epochs"] == stopped["epochsFinished"]
    back = client.post("/api/model/weights/go-back", json={"file_path": AUTODIFF}).json()
    assert back["inUse"] == "code"
    assert client.post("/api/model/weights/go-back", json={"file_path": AUTODIFF}).status_code == 409


def test_a_training_stops_at_its_limit_keeping_what_it_learned_and_keep_going_moves_it(fresh_weights, monkeypatch):
    monkeypatch.setenv(jobs.LEARN_ENV, "60")
    job_id = _submit(100_000)
    snap = _until(job_id, lambda s: s["status"] == "running" and len(s["progress"]) >= 1)
    assert snap["limit"] == 60
    assert client.post(f"/api/jobs/{job_id}/extend", json={"seconds": 30}).json()["limit"] == 90
    # The limit counts from the training's start, after the worker loaded
    # PsyNeuLink and built the model, not from the worker's start.
    assert snap["trainingStartedAt"] is not None and snap["trainingStartedAt"] >= snap["startedAt"]
    # Bring the limit to two seconds from now.
    job = jobs.job_manager.get(job_id)
    job.limit = int(time.time() - job.training_started_at) + 2
    snap = _terminal(job_id)
    assert snap["status"] == "done", snap.get("error")
    assert snap["result"]["stopped"]["reason"] == "time"
    assert snap["result"]["stopped"]["limit"] == job.limit
    assert snap["result"]["stopped"]["epochsFinished"] >= 1
    assert snap["result"]["weights"]["inUse"] == "learned"


def _limit_watch_stops(monkeypatch, *, started_ago, training_started_ago, limit):
    """Whether Learn's limit watch stops a training that is still going."""
    stopped = []
    monkeypatch.setattr(jobs.job_manager, "cancel", lambda job_id, reason=None: stopped.append(reason))

    class Proc:
        def poll(self):
            return None

    now = time.time()
    job = jobs.Job.__new__(jobs.Job)
    job.id, job.limit = "watch", limit
    job.started_at = now - started_ago
    job.training_started_at = None if training_started_ago is None else now - training_started_ago
    watch = jobs._LimitWatch(job, Proc())
    watch.start()
    time.sleep(0.6)
    watch.cancel()
    return stopped


def test_learns_limit_counts_the_training_not_the_start_up(monkeypatch):
    # 100 s since the worker started, but training began a moment ago: a
    # 50 s limit has not been reached, since start-up doesn't count.
    assert _limit_watch_stops(monkeypatch, started_ago=100, training_started_ago=0.1, limit=50) == []
    # Past the limit counted from the training's start, it stops.
    assert _limit_watch_stops(monkeypatch, started_ago=100, training_started_ago=60, limit=50) == ["time"]
    # A worker that never got as far as training is held to the limit from
    # its own start, so a stuck start-up still ends.
    assert _limit_watch_stops(monkeypatch, started_ago=100, training_started_ago=None, limit=50) == ["time"]
