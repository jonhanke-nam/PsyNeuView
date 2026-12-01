"""PyTorch models run in every kind of worker on macOS without crashing (#458).

On macOS a forked copy of a process that has imported PyTorch is aborted by
the Objective-C runtime the first time a model's backward pass starts
torch's device threads (they ask whether the MPS device is there). The
fork server's children were such copies, so every Learn of an autodiff
model, and every EGO run, ended in "Python quit unexpectedly". There, the
server now uses the pool of new interpreters, and the fork server, when
asked for by name, starts each child as a new interpreter.

Each test runs a small AutodiffComposition (a run and a short Learn) and
EGO through one way a task can run, and checks the task succeeded and that
macOS wrote no new crash report for Python. With ``PSYNEUVIEW_OS_SANDBOX=on``
the same runs go through the operating-system sandbox.
"""

from __future__ import annotations

import glob
import os
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "darwin", reason="the crash is macOS's (#458)")

BACKEND = Path(__file__).parent.parent
AUTODIFF = str(BACKEND / "demos" / "autodiff_feedforward.py")
EGO = str(BACKEND / "reference_models" / "Giallanza2024_ego_study2.py")
REPORTS = os.path.expanduser("~/Library/Logs/DiagnosticReports")


def _reports() -> set[str]:
    return set(glob.glob(os.path.join(REPORTS, "Python-*.ips")))


def _one_hot(i: int, n: int = 10) -> list[float]:
    return [1.0 if j == i else 0.0 for j in range(n)]


def _torch_tasks(send) -> None:
    """A run and a short Learn of a small autodiff model, and an EGO run."""
    learned = send("learn", {
        "file_path": AUTODIFF, "composition_name": "autodiff_comp",
        "inputs": {"input_layer": [[1.0, 0.0], [0.0, 1.0]]},
        "targets": {"output_layer": [[1.0, 0.0], [0.0, 1.0]]}, "epochs": 2,
    })
    assert "error" not in learned, learned.get("error")
    assert len(learned["trial_seconds"]) == 2
    ran = send("run", {"file_path": AUTODIFF, "composition_name": "autodiff_comp",
                       "inputs": {"input_layer": [[1.0, 0.0], [0.0, 1.0]]}})
    assert "error" not in ran, ran.get("error")
    ego = send("run", {"file_path": EGO, "composition_name": "EGO_comp",
                       "inputs": {"STATE": [_one_hot(0), _one_hot(1), _one_hot(2)]}})
    assert "error" not in ego, ego.get("error")


def _via_executor(task: str, params: dict) -> dict:
    from app.services.executor import learn_model, run_model
    if task == "learn":
        return learn_model(params["file_path"], params["composition_name"], params["inputs"],
                           params["targets"], epochs=params["epochs"])
    return run_model(params["file_path"], params["composition_name"], params["inputs"])


@pytest.mark.parametrize("mode", ["warm", "fork", "pool"])
def test_torch_models_run_and_learn_in_every_worker_without_a_crash(mode, monkeypatch):
    from app.services import sandbox
    from app.services.assistant import review as assistant_review
    if mode != "warm":
        # Each task in a fresh process, as while the assistant has written
        # something (or under the sandbox).
        monkeypatch.setenv("PSYNEUVIEW_WORKER_ISOLATION", mode)
        monkeypatch.setattr(assistant_review, "worker_must_be_fresh", lambda *a, **k: True)
    before = _reports()
    _torch_tasks(_via_executor)
    if mode != "warm":
        assert sandbox.isolation_mode() == mode
    assert _reports() - before == set(), "macOS wrote a crash report for Python"


def test_the_one_shot_worker_learns_without_a_crash():
    from app.services import sandbox
    before = _reports()
    _torch_tasks(lambda task, params: sandbox._run_cold(task, params, 300))
    assert _reports() - before == set(), "macOS wrote a crash report for Python"


def test_macos_uses_the_pool_and_never_forks_a_child():
    from app.services import sandbox, sandbox_worker
    assert not sandbox.fork_is_usable()
    assert sandbox_worker._children_start_fresh()


def test_a_learn_job_learns_without_a_crash():
    """The Learn tab's jobs (jobs.py) start a new interpreter per job, with
    the assistant off or on (#200, #458)."""
    import time

    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app, base_url="http://127.0.0.1")
    before = _reports()
    r = client.post("/api/jobs", json={
        "kind": "learn", "file_path": AUTODIFF, "composition_name": "autodiff_comp",
        "inputs": {"input_layer": [[1.0, 0.0], [0.0, 1.0]]},
        "targets": {"output_layer": [[1.0, 0.0], [0.0, 1.0]]}, "epochs": 2,
    })
    assert r.status_code == 200, r.text
    body = r.json()
    job_id = body["job"]["id"] if "job" in body else body["id"]
    deadline = time.time() + 300
    snap: dict = {}
    while time.time() < deadline:
        snap = client.get(f"/api/jobs/{job_id}").json()
        if snap.get("status") in ("done", "error", "canceled"):
            break
        time.sleep(0.2)
    assert snap.get("status") == "done", snap.get("error")
    assert _reports() - before == set(), "macOS wrote a crash report for Python"


def test_the_assistant_state_this_run_is_named():
    """The suite runs with the experimental assistant off and on (#200); each
    run of this file covers one state, and CI runs both."""
    from app.services import experimental
    assert experimental.started_on() == (os.environ.get(experimental.ENV) == "1")
