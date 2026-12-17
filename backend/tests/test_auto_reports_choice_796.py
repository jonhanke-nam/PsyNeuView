"""The switch, the question's answer and the random ID; memory over a session (#796)."""

import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import sandbox
from app.services.app_config import app_config_path
from app.services.auto_reports import choice, session_memory

URL = "/api/settings/automatic-reports"
client = TestClient(app)


def test_off_and_not_asked_to_start_with():
    s = client.get(URL).json()
    assert (s["on"], s["asked"], s["id"], s["available"]) == (False, False, None, True)


def test_on_makes_an_id_and_off_forgets_it():
    on = client.post(URL, json={"on": True}).json()
    assert on["on"] and on["asked"] and len(on["id"]) == 32
    assert client.get(URL).json()["id"] == on["id"]
    new = client.post(f"{URL}/new-id").json()
    assert new["id"] != on["id"] and len(new["id"]) == 32
    off = client.post(URL, json={"on": False}).json()
    assert (off["on"], off["asked"], off["id"]) == (False, True, None)
    assert json.loads(app_config_path().read_text())["automatic_reports"]["id"] is None
    assert client.post(f"{URL}/new-id").status_code == 409


def test_not_now_leaves_it_off():
    s = client.post(URL, json={"asked": True}).json()
    assert (s["on"], s["asked"], s["id"]) == (False, True, None)


@pytest.mark.parametrize("stored", [{"on": "yes"}, {"on": 1}, [], "on", {"on": True, "id": "Ada's Mac"}])
def test_an_edited_file_cant_switch_it_on_or_name_anyone(stored):
    app_config_path().write_text(json.dumps({"automatic_reports": stored}))
    s = choice.get()
    assert s["on"] is (isinstance(stored, dict) and stored.get("on") is True)
    assert s["id"] is None


@pytest.mark.parametrize("mode", ["container", "hosted"])
def test_never_on_a_shared_psyneuview(monkeypatch, mode):
    choice.change(on=True)
    monkeypatch.setenv("PSYNEUVIEW_DEPLOYMENT_MODE", mode)
    s = client.get(URL).json()
    assert (s["available"], s["on"], s["id"]) == (False, False, None)
    assert client.post(URL, json={"on": True}).status_code == 403
    assert client.get(f"{URL}/preview").status_code == 403


# ── Memory over a session ─────────────────────────────────────────────


@pytest.fixture
def memory(monkeypatch):
    session_memory.clear()
    use = {"server": 100, "runner": 500}
    runner = SimpleNamespace(pid=1111, poll=lambda: None)
    monkeypatch.setattr(sandbox, "_warm_worker", SimpleNamespace(_proc=runner))
    monkeypatch.setattr(session_memory, "_use", lambda pid: (use["runner" if pid == runner.pid else "server"], 1.0))
    yield SimpleNamespace(use=use, runner=runner)
    session_memory.clear()


def test_the_start_then_each_model_then_changes_only(memory):
    session_memory.note()
    session_memory.note()  # nothing changed
    memory.use["runner"] = 560
    session_memory.note(model_opened=True)
    session_memory.note(model_opened=True)  # the same, but a model was opened
    memory.use["runner"] = 565
    session_memory.note()  # too small a change
    memory.use["server"] = 150
    session_memory.note()
    assert [(p["models_opened"], p["server_mb"], p["runner_mb"]) for p in session_memory.points()] == \
        [(0, 100, 500), (1, 100, 560), (2, 100, 560), (2, 150, 565)]


def test_a_new_model_runner_gets_the_next_number(memory):
    session_memory.note()
    memory.runner.pid = 2222
    session_memory.note()
    assert [p["runner_number"] for p in session_memory.points()] == [1, 2]


def test_a_long_session_keeps_its_first_and_last_points(memory):
    for i in range(1000):
        memory.use["runner"] = 500 + i
        session_memory.note(model_opened=True)
    points = session_memory.points()
    assert len(points) <= session_memory.KEEP
    assert (points[0]["models_opened"], points[-1]["models_opened"]) == (1, 1000)
    assert [p["models_opened"] for p in points] == sorted(p["models_opened"] for p in points)


def test_no_model_runner_is_started_to_measure_it(monkeypatch):
    session_memory.clear()
    monkeypatch.setattr(sandbox, "_warm_worker", None)
    session_memory.note()
    [point] = session_memory.points()
    assert "runner_mb" not in point and point["server_mb"] > 0
    assert sandbox._warm_worker is None
    session_memory.clear()


def test_opening_a_model_is_counted_without_its_name(tmp_path):
    session_memory.clear()
    model = tmp_path / "Zebrafinch.py"
    model.write_text("import psyneulink as pnl\na = pnl.ProcessingMechanism(name='a')\nc = pnl.Composition(pathways=[a])\n")
    assert client.post("/api/model/load", json={"file_path": str(model)}).status_code == 200
    last = session_memory.points()[-1]
    assert last["models_opened"] == 1 and last["runner_mb"] > 50
    assert "Zebrafinch" not in json.dumps(session_memory.points())
    session_memory.clear()
