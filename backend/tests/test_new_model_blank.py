"""A new model starts blank: one empty Composition (#704).

Open ▸ New Model writes the source the frontend's ``newModelSource`` makes
(``frontend/src/utils/newModel.ts``); BLANK below is that source for a model
called ``new_model_1``. It must open and introspect with no error and no
nodes; Run must answer with no results rather than an error; show_graph must
draw it; and the first component placed must be written into that
Composition, under the Mechanisms banner.

The prompt suggests ``new_model_N``, the first number not used by a model file
in the folder a new model is saved to.
"""

from fastapi.testclient import TestClient

from app.api import routes
from app.main import app

client = TestClient(app)

BANNER = "# " + "=" * 62

BLANK = f"""# PsyNeuLink Model File
# Format Version: 1.0
# PsyNeuLink: 0.0.0
# Model: new_model_1

import psyneulink as pnl

{BANNER}
# Mechanisms
{BANNER}

{BANNER}
# Projections
{BANNER}

{BANNER}
# Compositions
{BANNER}

new_model_1 = pnl.Composition(name='new_model_1')
"""


def _blank(tmp_path):
    model = tmp_path / "new_model_1.py"
    model.write_text(BLANK)
    return model


def test_the_frontend_template_is_this_source():
    """BLANK is what the app writes; a change to one must change the other."""
    from pathlib import Path

    ts = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "utils" / "newModel.ts").read_text()
    assert f'const BANNER = "{BANNER}";' in ts
    for title in ("Mechanisms", "Projections", "Compositions"):
        assert f'section("{title}"' in ts
    assert "${name} = pnl.Composition(name='${name}')" in ts


def test_an_empty_composition_opens_with_no_nodes_and_no_error(tmp_path):
    resp = client.post("/api/model/load", json={"file_path": str(_blank(tmp_path))})
    assert resp.status_code == 200, resp.text
    model = resp.json()["model"]
    assert not model.get("error")
    [comp] = model["compositions"]
    assert comp["name"] == "new_model_1"
    assert comp["nodes"] == []
    assert comp["projections"] == []


def test_run_and_show_graph_answer_an_empty_model_without_an_error(tmp_path):
    model = _blank(tmp_path)
    resp = client.post("/api/model/run", json={
        "file_path": str(model), "composition_name": "new_model_1", "inputs": {},
    })
    assert resp.status_code == 200, resp.text
    assert resp.json()["results"] == []
    resp = client.post("/api/model/show-graph", json={
        "file_path": str(model), "composition_name": "new_model_1", "format": "dot",
    })
    assert resp.status_code == 200, resp.text


def test_the_first_node_is_added_to_that_composition(tmp_path):
    model = _blank(tmp_path)
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(model),
        "changes": {
            "action": "add_node", "var_name": "New_TransferMechanism_1",
            "type": "TransferMechanism", "params": {}, "composition": "new_model_1",
        },
    })
    assert resp.status_code == 200, resp.text
    source = model.read_text()
    assert "new_model_1.add_node(New_TransferMechanism_1)" in source
    # Under the Mechanisms banner, before the Projections one.
    assert source.index("# Mechanisms") < source.index("New_TransferMechanism_1 = ") < source.index("# Projections")
    resp = client.post("/api/model/load", json={"file_path": str(model)})
    [comp] = resp.json()["model"]["compositions"]
    assert [n["name"] for n in comp["nodes"]] == ["New_TransferMechanism_1"]


def test_the_suggested_name_is_the_first_new_model_number_not_taken(tmp_path, monkeypatch):
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path)
    resp = client.get("/api/models/new-model-name")
    assert resp.status_code == 200, resp.text
    assert resp.json()["suggested"] == "new_model_1"
    assert resp.json()["taken"] == []

    (tmp_path / "new_model_1.py").write_text(BLANK)
    (tmp_path / "new_model_3.py").write_text(BLANK)
    (tmp_path / "notes.txt").write_text("not a model")
    body = client.get("/api/models/new-model-name").json()
    assert body["suggested"] == "new_model_2"
    assert body["taken"] == ["new_model_1", "new_model_3"]
