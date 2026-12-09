"""After a model error, the next open uses a clean model engine (#634).

The report: "The underlying interpreter seemed to continue in an errored state
even across page refresh … I had to restart the server." The rename case
(#632) did it: a node named ``''`` left PsyNeuLink's registry unclearable, and
every later build in that worker raised. Now a build that raises outside the
model's own code is built once more in a fresh engine; a failed build is never
kept; and "Restart model engine" restarts it on request.
"""

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.main import app
from app.services import built_model_cache, recent_errors, sandbox

client = TestClient(app)

GOOD = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='COLOR INPUT')
b = pnl.TransferMechanism(name='RESPONSE')
comp = pnl.Composition(name='comp', pathways=[a, b])
"""


@pytest.fixture
def work(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", str(tmp_path))
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path)
    recent_errors.clear()
    return tmp_path


def _names(model):
    return {n.get("name") for c in model.get("compositions", []) for n in c.get("nodes", [])}


def test_an_error_that_breaks_the_worker_does_not_outlast_it(work):
    """The rename case: a preview of ``name=''``, then the real name, then a
    reload, then another model. Each builds; none needs a server restart."""
    path = work / "typed.py"
    path.write_text(GOOD)
    base = GOOD
    for typed in ["", "HUE"]:
        source = GOOD.replace("name='COLOR INPUT'", f"name='{typed}'")
        r = client.post("/api/model/save-source", json={"file_path": str(path), "source": source, "base_source": base})
        base = source
        assert r.status_code == 200, r.text
        assert not r.json()["model"].get("error"), r.json()["model"].get("error")
    r = client.post("/api/model/load", json={"file_path": str(path)})  # the page reload
    assert r.status_code == 200, r.text
    assert "HUE" in _names(r.json()["model"])
    other = work / "other.py"
    other.write_text(GOOD)
    r = client.post("/api/model/load", json={"file_path": str(other)})
    assert r.status_code == 200 and "COLOR INPUT" in _names(r.json()["model"])


BROKEN = {
    "error": "RegistryError: Must specify a name or component to remove an entry of dict",
    "errorDetails": {"type": "RegistryError", "message": "…", "frames": [], "raisedIn": "psyneulink",
                     "where": None, "text": "…"},
}


class _FakeWorker:
    def __init__(self, replies):
        self.replies = replies
        self.sent = 0

    def send_task(self, task, params, timeout, **kw):
        self.sent += 1
        return self.replies.pop(0)


def test_a_build_that_raised_outside_the_model_is_built_again_in_a_fresh_engine(monkeypatch):
    worker = _FakeWorker([dict(BROKEN), {"compositions": [{"name": "comp"}], "lineMap": {}}])
    restarts = []
    monkeypatch.setattr(sandbox, "_get_warm_worker", lambda *a, **k: worker)
    monkeypatch.setattr(sandbox, "restart_warm_worker", lambda: restarts.append(1) or True)
    result = sandbox._run_in_sandbox("introspect", {"file_path": None}, 30, None)
    assert restarts == [1] and worker.sent == 2
    assert result["compositions"] and result["engineRestarted"] is True


@pytest.mark.parametrize("task, reply", [
    # The model's own line raised: the model's error, not the engine's.
    ("introspect", {**BROKEN, "errorDetails": {**BROKEN["errorDetails"], "where": {"file": "m.py", "line": 3}}}),
    # A run is never run twice; its kept build is dropped in the worker instead.
    ("run", BROKEN),
    # It built: an error beside a graph is a notice about the model.
    ("introspect", {**BROKEN, "compositions": [{"name": "c"}]}),
    # No traceback: an error the worker worded itself.
    ("introspect", {"error": "No PsyNeuLink Composition found", "compositions": []}),
])
def test_other_errors_do_not_restart_the_engine(monkeypatch, task, reply):
    worker = _FakeWorker([dict(reply)])
    restarts = []
    monkeypatch.setattr(sandbox, "_get_warm_worker", lambda *a, **k: worker)
    monkeypatch.setattr(sandbox, "restart_warm_worker", lambda: restarts.append(1) or True)
    sandbox._run_in_sandbox(task, {"file_path": None}, 30, None)
    assert restarts == [] and worker.sent == 1


def test_a_build_that_raised_is_never_kept():
    built_model_cache.clear()
    calls = []

    def compute(params):
        calls.append(1)
        return dict(BROKEN)

    params = {"file_path": __file__}
    built_model_cache.introspect(dict(params), compute)
    built_model_cache.introspect(dict(params), compute)
    assert len(calls) == 2


def test_restart_model_engine_on_request(work):
    path = work / "good.py"
    path.write_text(GOOD)
    assert client.post("/api/model/load", json={"file_path": str(path)}).status_code == 200
    r = client.post("/api/engine/restart")
    assert r.status_code == 200 and r.json()["restarted"] is True
    r = client.post("/api/model/load", json={"file_path": str(path)})
    assert r.status_code == 200 and "COLOR INPUT" in _names(r.json()["model"])
