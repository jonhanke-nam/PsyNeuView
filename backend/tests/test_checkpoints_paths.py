"""A checkpoint is taken before every path that replaces a model's file (#722).

Every write of a model goes through ``file_writer.write_model_source``
(``test_model_writes_registered.py`` fails on one that doesn't), and that is
where the file's previous content is kept. These tests check it for each
path a user can take, through the routes, and that each says why; and a
source check that every call names its reason, so a new path can't land
with the default without a reviewer seeing it.
"""

from __future__ import annotations

import ast
import hashlib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.main import app
from app.services import app_settings, checkpoints

client = TestClient(app)

SOURCE = (
    "import psyneulink as pnl\n"
    "\n"
    "A = pnl.TransferMechanism(name='A', input_ports=['in_a'], output_ports=['out_a'])\n"
    "comp = pnl.Composition(name='comp', pathways=[A])\n"
)


@pytest.fixture
def model_file(tmp_path, monkeypatch):
    monkeypatch.setenv(checkpoints.CHECKPOINTS_DIR_ENV, str(tmp_path / "store"))
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", str(tmp_path))
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path)
    # The model isn't built: these tests are about what is written.
    monkeypatch.setattr(routes, "load_and_introspect", lambda *_a, **_k: {"compositions": [], "lineMap": {}})
    app_settings.set_checkpoints({"enabled": True})
    checkpoints.clear_error()
    path = tmp_path / "paths_722.py"
    path.write_text(SOURCE)
    return path


def _only(path: Path) -> dict:
    listed = checkpoints.list_checkpoints(path)["checkpoints"]
    assert len(listed) == 1, listed
    return listed[0]


EDITS = {
    "/api/model/save-source": (
        lambda p: {"file_path": p, "source": SOURCE + "# typed\n"},
        "save",
        None,
    ),
    "/api/model/update-param": (
        lambda p: {"file_path": p, "var_name": "A", "param_name": "noise", "new_value": "0.5"},
        "graph",
        "change a parameter",
    ),
    "/api/model/update-function-type": (
        lambda p: {"file_path": p, "var_name": "A", "new_function_class": "Logistic"},
        "graph",
        "change a function",
    ),
    "/api/model/rename-port": (
        lambda p: {"file_path": p, "var_name": "A", "port_kind": "input",
                   "current_names": ["in_a"], "old_name": "in_a", "new_name": "in_b"},
        "graph",
        "change a port list",
    ),
    "/api/model/add-port": (
        lambda p: {"file_path": p, "var_name": "A", "port_kind": "output",
                   "current_names": ["out_a"], "new_name": "out_b"},
        "graph",
        None,
    ),
    "/api/model/rename-node": (
        lambda p: {"file_path": p, "var_name": "A", "new_name": "B",
                   "existing_names": ["A"], "current_name": "A"},
        "graph",
        "rename a node",
    ),
    "/api/model/structural-change": (
        lambda p: {"file_path": p, "changes": {"action": "add_node", "var_name": "C",
                                              "node_type": "TransferMechanism", "params": {}}},
        "graph",
        "change the graph",
    ),
}


@pytest.mark.parametrize("route", list(EDITS))
def test_each_edit_route_keeps_the_file_before_replacing_it(model_file, route):
    body, reason, detail = EDITS[route]
    resp = client.post(route, json=body(str(model_file)))
    assert resp.status_code == 200, resp.text
    assert model_file.read_text() != SOURCE
    cp = _only(model_file)
    assert cp["reason"] == reason
    if detail:
        assert cp["detail"] == detail
    assert checkpoints.get(model_file, cp["id"])["source"] == SOURCE


def test_nothing_is_kept_while_checkpoints_are_off(model_file):
    app_settings.set_checkpoints({"enabled": False})
    resp = client.post("/api/model/save-source", json={"file_path": str(model_file), "source": SOURCE + "# x\n"})
    assert resp.status_code == 200
    assert checkpoints.list_checkpoints(model_file)["checkpoints"] == []


def test_a_save_that_changes_nothing_keeps_nothing(model_file):
    client.post("/api/model/save-source", json={"file_path": str(model_file), "source": SOURCE})
    assert checkpoints.list_checkpoints(model_file)["checkpoints"] == []


def test_a_checkpoint_error_never_stops_the_save(model_file, monkeypatch):
    def broken(*_a, **_k):
        raise OSError("No space left on device")

    monkeypatch.setattr(checkpoints, "create", broken)
    resp = client.post("/api/model/save-source", json={"file_path": str(model_file), "source": SOURCE + "# x\n"})
    assert resp.status_code == 200
    assert model_file.read_text().endswith("# x\n")
    checkpoints.flush()  # the store runs in the background, after the save
    status = client.get("/api/settings/checkpoints").json()
    assert "No space left" in status["error"]
    client.post("/api/checkpoints/error/clear")
    assert client.get("/api/settings/checkpoints").json()["error"] is None


def test_save_a_copy_over_an_existing_file_keeps_that_file(model_file, tmp_path):
    other = tmp_path / "other_722.py"
    other.write_text("x = 1\n")
    resp = client.post("/api/model/save-copy", json={
        "file_path": str(model_file), "fmt": "py", "file_name": "other_722.py",
        "directory": str(tmp_path), "source": SOURCE, "overwrite": True,
    })
    assert resp.status_code == 200, resp.text
    cp = _only(other)
    assert cp["reason"] == "write"
    assert checkpoints.get(other, cp["id"])["source"] == "x = 1\n"


def test_assistant_write_keeps_the_previous_version(model_file, tmp_path, monkeypatch):
    from app.services.assistant import files, review

    monkeypatch.setenv(files.STATE_DIR_ENV, str(tmp_path / "state"))
    monkeypatch.setenv(review.STATE_ENV, str(tmp_path / "state" / "review.json"))
    files.set_folders_provider(lambda: [{"path": str(tmp_path), "access": "read_write"}])
    try:
        files.write_model_file(str(model_file), SOURCE + "# assistant\n",
                               base_hash=hashlib.sha256(SOURCE.encode()).hexdigest())
    finally:
        files.set_folders_provider(files._folders_from_settings)
    cp = _only(model_file)
    assert cp["reason"] == "assistant"
    assert checkpoints.get(model_file, cp["id"])["source"] == SOURCE


def test_star_import_conversion_and_its_undo(model_file, monkeypatch):
    star = "from psyneulink import *\n\nA = TransferMechanism(name='A')\n"
    model_file.write_text(star)
    resp = client.post("/api/model/load", json={"file_path": str(model_file)})
    assert resp.status_code == 200, resp.text
    assert model_file.read_text() != star
    cp = _only(model_file)
    assert cp["reason"] == "convert"
    assert checkpoints.get(model_file, cp["id"])["source"] == star

    converted = model_file.read_text()
    resp = client.post("/api/model/undo-star-convert", json={"file_path": str(model_file)})
    assert resp.status_code == 200, resp.text
    newest = checkpoints.list_checkpoints(model_file)["checkpoints"][0]
    assert newest["reason"] == "convert"
    assert checkpoints.get(model_file, newest["id"])["source"] == converted


def test_reset_a_demo_keeps_the_edited_copy(tmp_path, monkeypatch):
    monkeypatch.setenv(checkpoints.CHECKPOINTS_DIR_ENV, str(tmp_path / "store"))
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", str(tmp_path / "work"))
    monkeypatch.setattr(routes, "load_and_introspect", lambda *_a, **_k: {"compositions": [], "lineMap": {}})
    app_settings.set_checkpoints({"enabled": True})
    demos = client.get("/api/demos").json()
    name = (demos[0]["name"] if isinstance(demos, list) else demos["demos"][0]["name"])
    first = client.post("/api/demos/reset", json={"demo_name": name})
    assert first.status_code == 200, first.text
    working = Path(first.json()["filePath"] if "filePath" in first.json() else first.json()["file_path"])
    working.write_text(working.read_text() + "# my edit\n")
    edited = working.read_text()
    again = client.post("/api/demos/reset", json={"demo_name": name})
    assert again.status_code == 200, again.text
    cp = _only(working)
    assert cp["reason"] == "reset"
    assert checkpoints.get(working, cp["id"])["source"] == edited


# ── Every call names its reason ────────────────────────────────────────

APP = Path(__file__).resolve().parent.parent / "app"

#: Calls that may use the default reason ("write"): each writes a file the
#: model didn't have before, or puts back a failed change (checkpoint=False).
DEFAULT_REASON_OK = {
    ("api/routes.py", "import_project"): "a new file, named so it doesn't replace one",
    ("api/routes.py", "import_mdf"): "a new file, named so it doesn't replace one",
    ("api/routes.py", "save_as"): "Save As: refuses to replace a file unless told to; kept as 'write' when it does",
}


def _calls(name: str):
    for path in APP.rglob("*.py"):
        tree = ast.parse(path.read_text())
        for fn in ast.walk(tree):
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for node in ast.walk(fn):
                if isinstance(node, ast.Call) and getattr(node.func, "id", getattr(node.func, "attr", None)) == name:
                    yield str(path.relative_to(APP)), fn.name, {k.arg for k in node.keywords}


def test_every_model_write_says_why():
    missing = []
    for file, fn, kws in _calls("write_model_source"):
        if file == "services/file_writer.py":
            continue  # the funnel itself: write_generated_source and save_source pass theirs
        if "reason" in kws or "checkpoint" in kws or (file, fn) in DEFAULT_REASON_OK:
            continue
        missing.append(f"{file}:{fn}")
    assert missing == [], (
        "These write a model without saying why a checkpoint was taken "
        "(reason=…, from checkpoints.REASONS), or checkpoint=False for putting "
        f"back a failed change: {missing}"
    )


def test_undo_star_convert_refuses_a_file_changed_elsewhere(tmp_path, monkeypatch):
    """Taking back the conversion replaces the whole file, so it isn't done
    over a change the page never saw (#795); the backup is kept for later."""
    monkeypatch.setattr(routes, "load_and_introspect", lambda *_a, **_k: {"compositions": [], "lineMap": {}})
    star = "from psyneulink import *\na = TransferMechanism(name='a')\n"
    f = tmp_path / "m.py"
    f.write_text(star)
    seen = client.post("/api/model/load", json={"file_path": str(f)}).json()["source"]
    f.write_text(seen + "# elsewhere\n")
    body = {"file_path": str(f), "base_source": seen}
    refused = client.post("/api/model/undo-star-convert", json=body)
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"]["disk_source"] == seen + "# elsewhere\n"
    assert f.read_text() == seen + "# elsewhere\n"
    f.write_text(seen)
    assert client.post("/api/model/undo-star-convert", json=body).status_code == 200
    assert f.read_text() == star
