"""Opening a model has a time limit that suits a slow computer, and Cancel (#509).

The model runner allowed 30 seconds to build a model being opened. A model
that takes 3 seconds on a fast Mac can take longer than that on an older
laptop or a busy one, and the open failed. The limit is now 120 seconds, set
by ``PSYNEUVIEW_OPEN_SECONDS``; a model that never finishes building is still
stopped, with a message naming the limit and how to raise it; and the person
can cancel a slow open, which really ends the build.

The models here sleep while they build, standing in for a slow computer.
"""

from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import open_limits, sandbox

client = TestClient(app)

_SLOW_MODEL = '''\
import time

import psyneulink as pnl

time.sleep({seconds})  # a slow build, as on a slow or busy computer

slow_a = pnl.ProcessingMechanism(name="slow_a")
slow_comp = pnl.Composition(name="slow_comp", pathways=[[slow_a]])
'''


def _slow_model(tmp_path, seconds: float):
    path = tmp_path / "slow_build_model.py"
    path.write_text(_SLOW_MODEL.format(seconds=seconds))
    return str(path)


def _open(path: str):
    return client.post("/api/model/load", json={"file_path": path})


# ── the limit ──────────────────────────────────────────────────────────


def test_the_limit_is_generous_by_default(monkeypatch):
    monkeypatch.delenv(open_limits.OPEN_ENV, raising=False)
    assert open_limits.open_seconds() == 120


@pytest.mark.parametrize("raw, expected", [("300", 300), ("0", 1), ("99999", 3600), ("soon", 120), ("", 120)])
def test_the_limit_is_set_within_bounds(monkeypatch, raw, expected):
    monkeypatch.setenv(open_limits.OPEN_ENV, raw)
    assert open_limits.open_seconds() == expected


def test_a_slow_build_opens_within_the_limit_and_is_stopped_past_it(tmp_path, monkeypatch):
    model = _slow_model(tmp_path, 4)

    # A tiny limit stops it, and the message says which limit and how to raise it.
    monkeypatch.setenv(open_limits.OPEN_ENV, "2")
    t0 = time.time()
    resp = _open(model)
    assert resp.status_code == 422, resp.text
    body = resp.json()
    assert body["reason"] == "open_time_limit"
    assert "after 2 seconds" in body["detail"]
    assert open_limits.OPEN_ENV in body["detail"]
    assert time.time() - t0 < 30, "the limit didn't stop the build"

    # Under a limit it fits in, the same model opens (and the runner, restarted
    # after being stopped, is ready for it).
    monkeypatch.setenv(open_limits.OPEN_ENV, "60")
    resp = _open(model)
    assert resp.status_code == 200, resp.text
    names = [c["name"] for c in resp.json()["model"]["compositions"]]
    assert "slow_comp" in names


# ── Cancel ─────────────────────────────────────────────────────────────


def test_cancel_with_nothing_opening_says_so():
    resp = client.post("/api/model/cancel-open")
    assert resp.status_code == 200
    assert resp.json() == {"cancelled": False}


def test_cancel_stops_a_slow_open_and_the_next_open_works(tmp_path, monkeypatch):
    monkeypatch.delenv(open_limits.OPEN_ENV, raising=False)
    model = _slow_model(tmp_path, 60)
    answer: dict = {}

    def open_it():
        answer["resp"] = _open(model)
        answer["at"] = time.time()

    opener = threading.Thread(target=open_it, daemon=True)
    opener.start()

    # Wait until the runner is building it, then cancel.
    worker = None
    deadline = time.time() + 60
    while time.time() < deadline:
        worker = sandbox._warm_worker
        if worker is not None and worker._cancellable:
            break
        time.sleep(0.05)
    assert worker is not None and worker._cancellable, "the open never reached the runner"
    cancelled_at = time.time()
    resp = client.post("/api/model/cancel-open")
    assert resp.json() == {"cancelled": True}

    opener.join(60)
    assert not opener.is_alive(), "the open kept going after Cancel"
    assert answer["resp"].status_code == 409, answer["resp"].text
    assert answer["resp"].json()["reason"] == "open_cancelled"
    # Stopped, not waited out: well short of the model's 60-second build.
    assert answer["at"] - cancelled_at < 30

    # The runner is ready for the next open.
    quick = _slow_model(tmp_path, 0)
    resp = _open(quick)
    assert resp.status_code == 200, resp.text


def test_runs_and_background_work_are_never_cancellable(monkeypatch):
    seen: list[tuple[str, bool]] = []

    class _Fake:
        def send_task(self, task, params, timeout, cancellable=False, **_):
            seen.append((task, cancellable))
            return {"ok": True}

    monkeypatch.setattr(sandbox, "_get_warm_worker", lambda *a, **k: _Fake())
    sandbox.run_in_sandbox("introspect", {}, timeout=5)
    sandbox.run_in_sandbox("run", {}, timeout=5)
    sandbox.run_in_sandbox("learn", {}, timeout=5)
    with sandbox.giving_way():
        sandbox.run_in_sandbox("introspect", {}, timeout=5)
    assert seen == [("introspect", True), ("run", False), ("learn", False), ("introspect", False)]
