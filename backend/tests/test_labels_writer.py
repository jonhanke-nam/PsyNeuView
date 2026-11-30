"""Writing a node's PsyNeuLink labels back into the model code (#459, step 4).

Each edit writes the whole set for one kind, input or output, as
``params={pnl.INPUT_LABELS_DICT: {...}}`` / ``OUTPUT_LABELS_DICT``, keeping the
form the user wrote: the port-0 shorthand stays the shorthand, per-port keys
keep their names or indices. The round-trip tests write, load the model again
and check the Inspector reads back exactly what was written.
"""

import ast
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.introspector import _load_and_introspect_inprocess
from app.services.labels_writer import OUTPUT_PER_PORT_REFUSED, apply_labels_change, update_labels_block

FIXTURE = Path(__file__).parent / "fixtures" / "value_labels.py"
client = TestClient(app)


@pytest.fixture
def model(tmp_path):
    path = tmp_path / "value_labels.py"
    shutil.copy(FIXTURE, path)
    return path


def _labels(path, node):
    result = _load_and_introspect_inprocess(str(path))
    assert "error" not in result, result.get("error")
    nodes = {n["name"]: n for c in result["compositions"] for n in c["nodes"]}
    return nodes[node].get("labelsDicts")


def _group(port, *pairs):
    return {"portIndex": port, "labels": [{"label": k, "value": v} for k, v in pairs]}


def _decl(source, name):
    tree = ast.parse(source)
    for stmt in tree.body:
        if isinstance(stmt, ast.Assign) and stmt.targets[0].id == name:
            return ast.get_source_segment(source, stmt)
    raise AssertionError(name)


def test_shorthand_stays_shorthand_and_round_trips(model):
    groups = [_group(0, ("red", [1, 0, 0]), ("cyan", [0, 1, 1]))]
    source, note = apply_labels_change(str(model), "color_input", "input", groups, ["InputPort-0"])
    assert note is None
    decl = _decl(source, "color_input")
    assert "pnl.INPUT_LABELS_DICT: {\n            'red': [1, 0, 0],\n            'cyan': [0, 1, 1],\n        }," in decl
    # The output labels beside it are untouched.
    assert "pnl.OUTPUT_LABELS_DICT: {\n            'red': [1, 0, 0],\n            'green': [0, 1, 0]," in decl
    [read] = _labels(model, "color_input")["input"]
    assert read["fromShorthand"] is True
    assert read["labels"] == groups[0]["labels"]


def test_per_port_keys_keep_their_form(model):
    # RED_task is keyed by name and WORD_task by index 1 in the fixture.
    groups = [_group(0, ("name_colour", [1, 0])), _group(1, ("on", [1]), ("off", [0]), ("half", [0.5]))]
    source, note = apply_labels_change(str(model), "task_demand", "input", groups, ["RED_task", "WORD_task"])
    assert note is None
    decl = _decl(source, "task_demand")
    assert "'RED_task': {" in decl and "1: {" in decl and "'half': [0.5]," in decl
    read = _labels(model, "task_demand")["input"]
    assert [(g["portIndex"], g["fromShorthand"]) for g in read] == [(0, False), (1, False)]
    assert [g["labels"] for g in read] == [g["labels"] for g in groups]


def test_second_port_turns_shorthand_into_per_port_by_name():
    block = (
        "m = pnl.ProcessingMechanism(\n"
        "    input_ports=['A', 'B'],\n"
        "    params={pnl.INPUT_LABELS_DICT: {'x': [0]}},\n"
        "    name='m'\n"
        ")"
    )
    updated, note = update_labels_block(block, "input", [_group(0, ("x", [0])), _group(1, ("y", [1]))], ["A", "B"])
    assert "per port, keyed by port name" in note
    assert "'A': {" in updated and "'B': {" in updated
    ast.parse(updated)


def test_new_labels_add_params_with_the_declarations_prefix(model):
    source, _ = apply_labels_change(
        str(model), "response", "output", [_group(0, ("red", [1, 0, 0]))], ["RESULT"],
    )
    assert "params={\n        pnl.OUTPUT_LABELS_DICT: {\n            'red': [1, 0, 0]," in _decl(source, "response")
    [read] = _labels(model, "response")["output"]
    assert read["labels"] == [{"label": "red", "value": [1, 0, 0]}]
    # A star-import model gets the bare name.
    updated, _ = update_labels_block("m = TransferMechanism(name='m')", "input", [_group(0, ("a", [1]))], ["I"])
    assert "INPUT_LABELS_DICT: {" in updated and "pnl." not in updated


def test_other_params_entries_are_kept():
    block = "m = pnl.T(params={pnl.NOISE: 0.1}, name='m')"
    updated, _ = update_labels_block(block, "input", [_group(0, ("a", [1, 0]))], ["I"])
    assert "pnl.NOISE: 0.1, pnl.INPUT_LABELS_DICT: {" in updated
    removed, _ = update_labels_block(updated, "input", [], ["I"])
    assert removed == "m = pnl.T(params={pnl.NOISE: 0.1}, name='m')"


def test_removing_the_last_label_removes_the_entry_then_params(model):
    source, _ = apply_labels_change(str(model), "color_input", "output", [], ["RESULT"])
    decl = _decl(source, "color_input")
    assert "OUTPUT_LABELS_DICT" not in decl and "INPUT_LABELS_DICT" in decl
    source, _ = apply_labels_change(str(model), "color_input", "input", [], ["InputPort-0"])
    assert "params" not in _decl(source, "color_input")
    assert _labels(model, "color_input") is None


def test_constructor_argument_form_is_edited_in_place():
    block = "m = pnl.T(input_labels={'a': [1]}, name='m')"
    updated, _ = update_labels_block(block, "input", [_group(0, ("b", [0]))], ["I"])
    assert updated.startswith("m = pnl.T(input_labels={\n    'b': [0],\n}, name='m')")
    assert "params" not in updated


def test_output_labels_on_another_port_are_refused():
    with pytest.raises(ValueError, match="first output port only"):
        update_labels_block("m = pnl.T(name='m')", "output", [_group(1, ("a", [1]))], ["O0", "O1"])
    assert "upstream bug" in OUTPUT_PER_PORT_REFUSED


def test_per_port_output_labels_for_port_0_become_the_shorthand():
    block = "m = pnl.T(params={pnl.OUTPUT_LABELS_DICT: {0: {'a': [1], 'b': [0]}}}, name='m')"
    updated, note = update_labels_block(block, "output", [_group(0, ("a", [1]), ("b", [0]), ("c", [2]))], ["O"])
    assert "port-0 shorthand" in note
    assert "{\n    'a': [1],\n    'b': [0],\n    'c': [2],\n}" in updated


@pytest.mark.parametrize("groups, message", [
    ([_group(0, ("", [1]))], "needs a name"),
    ([_group(0, ("a", [1]), ("a", [2]))], "two labels called 'a'"),
    ([_group(0, ("a", []))], "can't be empty"),
    ([_group(0, ("a", ["x"]))], "must be numbers"),
    ([_group(3, ("a", [1]))], "no input port 3"),
])
def test_bad_labels_are_refused(groups, message):
    with pytest.raises(ValueError, match=message):
        update_labels_block("m = pnl.T(name='m')", "input", groups, ["I"])


def test_route_writes_rebuilds_and_checks_the_shape(model):
    body = {
        "file_path": str(model), "var_name": "color_input", "kind": "input",
        "groups": [_group(0, ("red", [1, 0, 0]), ("cyan", [0, 1, 1]))], "port_names": ["InputPort-0"],
    }
    resp = client.post("/api/model/update-labels", json=body)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert "'cyan': [0, 1, 1]" in data["source"] and model.read_text() == data["source"]
    nodes = {n["varName"]: n for c in data["model"]["compositions"] for n in c["nodes"]}
    assert [e["label"] for e in nodes["color_input"]["labelsDicts"]["input"][0]["labels"]] == ["red", "cyan"]

    # A value that doesn't fit the port: refused, and the file is left as it was.
    before = model.read_text()
    body["groups"] = [_group(0, ("red", [1, 0]))]
    resp = client.post("/api/model/update-labels", json=body)
    assert resp.status_code == 400
    assert "takes 3 numbers, the label has 2" in resp.json()["detail"]
    assert model.read_text() == before


def test_route_refuses_per_port_output_labels(model):
    resp = client.post("/api/model/update-labels", json={
        "file_path": str(model), "var_name": "task_demand", "kind": "output",
        "groups": [_group(1, ("a", [1]))], "port_names": ["OutputPort-0", "OutputPort-1"],
    })
    assert resp.status_code == 400
    assert "first output port only" in resp.json()["detail"]


def test_route_puts_the_file_back_when_the_model_no_longer_builds(model, monkeypatch):
    import app.api.routes as routes

    monkeypatch.setattr(routes, "load_and_introspect", lambda *a, **k: {"error": "it broke"})
    before = model.read_text()
    resp = client.post("/api/model/update-labels", json={
        "file_path": str(model), "var_name": "color_input", "kind": "input",
        "groups": [_group(0, ("red", [1, 0, 0]))], "port_names": ["InputPort-0"],
    })
    assert resp.status_code == 400
    assert "model is unchanged: it broke" in resp.json()["detail"]
    assert model.read_text() == before
