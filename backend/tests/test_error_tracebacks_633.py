"""A model error keeps its full traceback, for the page and the diagnostics (#633).

The report: "I was only able to see the final exception text, and I couldn't
find a full traceback anywhere, including in the diagnostics json." Every
worker error now carries ``errorDetails`` (every frame, marked PsyNeuView,
PsyNeuLink, your model, Python or library), kept under an id the reply names.
"""

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import routes
from app.main import app
from app.services import error_details, recent_errors

client = TestClient(app)

# Fails inside PsyNeuLink, at line 5 of the model.
BAD_PROJECTION = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='a', input_shapes=2)
b = pnl.TransferMechanism(name='b', input_shapes=3)
p = pnl.MappingProjection(sender=a, receiver=b, matrix=[[1, 2], [3, 4]])
comp = pnl.Composition(name='comp', pathways=[a, p, b])
"""

GOOD = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='a', input_shapes=2)
comp = pnl.Composition(name='comp', pathways=[a])
"""


@pytest.fixture
def work(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", str(tmp_path))
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path)
    recent_errors.clear()
    return tmp_path


def _assert_private(details: dict):
    """Paths are cut down, the home folder never appears, and of the model's
    own code only the error line is kept."""
    home = os.path.expanduser("~")
    for f in details["frames"]:
        assert not f["file"].startswith("/"), f
        assert home not in f["file"]
    model_code = [f for f in details["frames"] if f["owner"] == "model" and f["code"]]
    assert len(model_code) <= 1
    assert home not in details["text"]


def test_a_load_error_reaches_the_page_and_the_diagnostics(work):
    path = work / "bad_projection.py"
    path.write_text(BAD_PROJECTION)
    r = client.post("/api/model/load", json={"file_path": str(path)})
    assert r.status_code == 200, r.text
    model = r.json()["model"]
    # PsyNeuLink's own words for the mismatch: a ProjectionError naming the
    # width in releases so far; PsyNeuLink devel now says the shapes don't match.
    assert any(w in model["error"] for w in ("ProjectionError", "Width", "does not match the shape")), model["error"]
    details = model["errorDetails"]
    owners = [f["owner"] for f in details["frames"]]
    assert "model" in owners and "psyneulink" in owners
    assert details["raisedIn"] == "psyneulink"
    assert details["where"] == {"file": "bad_projection.py", "line": 5}
    assert "[PsyNeuLink] File \"psyneulink/" in details["text"]
    assert "[Your model] File \"bad_projection.py\", line 5" in details["text"]
    _assert_private(details)

    # The same, by the id the reply named.
    one = client.get(f"/api/errors/{model['errorId']}").json()
    assert one["text"] == details["text"] and one["model"] == "bad_projection.py"
    # And in the diagnostics' list, with the versions.
    recent = client.get("/api/errors/recent").json()
    assert recent["versions"]["psyneulink"]
    assert recent["errors"][0]["id"] == model["errorId"]


def test_a_run_error_names_its_traceback_in_a_header(work):
    path = work / "good.py"
    path.write_text(GOOD)
    r = client.post("/api/model/run", json={
        "file_path": str(path), "composition_name": "comp",
        "inputs": {"a": [[1, 2, 3, 4, 5]]},  # the wrong width
    })
    assert r.status_code == 400, r.text
    assert isinstance(r.json()["detail"], (str, dict))  # unchanged for every caller
    error_id = r.headers.get("X-PsyNeuView-Error-Id")
    assert error_id, "the reply names the traceback"
    details = client.get(f"/api/errors/{error_id}").json()
    assert details["task"] == "run"
    assert any(f["owner"] in ("psyneulink", "psyneuview") for f in details["frames"])
    _assert_private(details)


def test_an_unknown_error_id_is_a_404():
    assert client.get("/api/errors/nope").status_code == 404


def test_frames_are_marked_by_whose_code_they_are(tmp_path):
    model = tmp_path / "m.py"
    helper = tmp_path / "helpers" / "h.py"
    assert error_details.owner_and_path(str(model), str(model)) == ("model", "m.py")
    assert error_details.owner_and_path(str(helper), str(model)) == ("model", "helpers/h.py")
    app_file = str(Path(error_details.__file__))
    assert error_details.owner_and_path(app_file, None) == ("psyneuview", "app/services/error_details.py")
    import psyneulink

    pnl_file = str(Path(psyneulink.__file__).parent / "core" / "globals" / "registry.py")
    assert error_details.owner_and_path(pnl_file, None) == ("psyneulink", "psyneulink/core/globals/registry.py")
    import json

    assert error_details.owner_and_path(json.__file__, None) == ("python", "json/__init__.py")
    assert error_details.owner_and_path("<frozen importlib._bootstrap>", None)[0] == "python"


def test_a_chained_error_keeps_its_cause():
    try:
        try:
            raise KeyError("inner")
        except KeyError as e:
            raise ValueError("outer") from e
    except ValueError as e:
        d = error_details.describe(e)
    assert [c["type"] for c in d["chain"]] == ["KeyError"]
    assert "direct cause" in d["text"]
    assert d["text"].rstrip().endswith("ValueError: outer")


def test_only_the_last_errors_are_kept():
    recent_errors.clear()
    ids = [recent_errors.record({"type": "E", "message": str(i), "frames": [], "text": ""}) for i in range(25)]
    assert len(recent_errors.recent()) == recent_errors.KEEP
    assert recent_errors.get(ids[0]) is None and recent_errors.get(ids[-1])["message"] == "24"
