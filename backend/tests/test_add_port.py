"""Add a port to a mechanism, and remove it, from the graph (#656).

"Add port" writes the new port into the mechanism's constructor
(``input_ports`` / ``output_ports`` / ``control_signals`` / ``gating_signals``)
as a structural change, keeping the ports it already has. The route builds
the model afterwards and puts the file back, with PsyNeuLink's reason, when
it doesn't build. These go through the same route the page uses and check
that the model still builds and runs.
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.executor import run_model
from app.services.introspector import load_and_introspect
from app.services.port_writer import add_port, list_declared_ports, remove_port

client = TestClient(app)

MODEL = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='A', input_shapes=3)
b = pnl.TransferMechanism(name='B', input_shapes=3)
comp = pnl.Composition(name='comp', pathways=[a, b])
"""

CONTROL_MODEL = """\
import psyneulink as pnl

task = pnl.TransferMechanism(name='Task')
ctrl = pnl.ControlMechanism(name='Ctrl', control_signals=[(pnl.SLOPE, task)])
comp = pnl.Composition(name='comp', pathways=[task])
comp.add_node(ctrl)
"""


@pytest.fixture
def model(tmp_path) -> Path:
    path = tmp_path / "model.py"
    path.write_text(MODEL)
    return path


def _change(path, changes):
    return client.post("/api/model/structural-change", json={"file_path": str(path), "changes": changes})


def _node(model, var):
    for comp in model["compositions"]:
        for node in comp.get("nodes", []):
            if node.get("varName") == var:
                return node
    raise AssertionError(f"{var} not in the model")


A_INPUTS = [{"name": "InputPort-0", "shape": [3]}]


def test_an_input_and_an_output_port_on_a_transfer_mechanism_build_and_run(model):
    resp = _change(model, {
        "action": "add_port", "var_name": "a", "port_kind": "input",
        "name": "cue", "size": 2, "existing": A_INPUTS,
    })
    assert resp.status_code == 200, resp.text
    assert "a = pnl.TransferMechanism(name='A', input_shapes=[3, 2], input_ports=['InputPort-0', 'cue'])" in resp.json()["source"]

    resp = _change(model, {
        "action": "add_port", "var_name": "a", "port_kind": "output",
        "name": "copy", "existing": [{"name": "RESULT", "shape": [3]}],
    })
    assert resp.status_code == 200, resp.text
    assert "output_ports=['RESULT', 'copy']" in resp.json()["source"]

    node = _node(resp.json()["model"], "a")
    assert [p["name"] for p in node["inputPorts"]] == ["InputPort-0", "cue"]
    assert [p["shape"] for p in node["inputPorts"]] == [[3], [2]]
    assert [p["name"] for p in node["outputPorts"]] == ["RESULT", "copy"]

    result = run_model(str(model), "comp", {"a": [[[1, 2, 3], [4, 5]]]}, use_sandbox=False)
    assert "error" not in result, result
    assert result["results"]


def test_a_port_is_appended_to_a_list_the_code_writes(model):
    model.write_text(MODEL.replace("input_shapes=3)", "input_shapes=[3, 1], input_ports=['x', 'y'])", 1))
    source = add_port(model.read_text(), {
        "var_name": "a", "port_kind": "input", "name": "z",
        "existing": [{"name": "x", "shape": [3]}, {"name": "y", "shape": [1]}],
    })
    assert "input_shapes=[3, 1, 1], input_ports=['x', 'y', 'z']" in source


def test_default_size_ports_need_no_input_shapes():
    source = "import psyneulink as pnl\nm = pnl.ProcessingMechanism(name='M')\n"
    out = add_port(source, {"var_name": "m", "port_kind": "input", "name": "two",
                            "existing": [{"name": "InputPort-0", "shape": [1]}]})
    assert "m = pnl.ProcessingMechanism(name='M', input_ports=['InputPort-0', 'two'])" in out


def test_a_control_signal_on_a_control_mechanism(tmp_path):
    path = tmp_path / "ctl.py"
    path.write_text(CONTROL_MODEL)
    resp = _change(path, {
        "action": "add_port", "var_name": "ctrl", "port_kind": "control", "name": "gain_signal",
        "existing": [{"name": "Task[slope] ControlSignal", "shape": [1]}],
    })
    assert resp.status_code == 200, resp.text
    assert "control_signals=[(pnl.SLOPE, task), 'gain_signal']" in resp.json()["source"]
    node = _node(resp.json()["model"], "ctrl")
    assert "gain_signal" in [p["name"] for p in node["outputPorts"]]
    result = run_model(str(path), "comp", {"task": [[1.0]]}, use_sandbox=False)
    assert "error" not in result, result


def test_a_gating_signal_on_a_gating_mechanism():
    source = "import psyneulink as pnl\ng = pnl.GatingMechanism(name='G')\n"
    out = add_port(source, {"var_name": "g", "port_kind": "gating", "name": "gate_a",
                            "existing": [{"name": "GatingSignal-0", "shape": [1]}]})
    assert "gating_signals=['GatingSignal-0', 'gate_a']" in out


@pytest.mark.parametrize("changes, message", [
    ({"port_kind": "output", "name": "RESULT"}, "already has an output port named 'RESULT'"),
    ({"port_kind": "input", "name": "2bad"}, "can't be a port name"),
    ({"port_kind": "input", "name": ""}, "needs a name"),
    ({"port_kind": "input", "name": "x", "size": 0}, "between 1 and"),
    ({"port_kind": "input", "name": "x", "size": "two"}, "whole number"),
    ({"port_kind": "output", "name": "x", "size": 2}, "only for an input port"),
    ({"port_kind": "input", "name": "x", "var_name": "nowhere"}, "Couldn't find where 'nowhere' is made"),
    ({"port_kind": "mystery", "name": "x"}, "Unknown kind of port"),
])
def test_refused_with_a_reason(model, changes, message):
    full = {"action": "add_port", "var_name": "a",
            "existing": [{"name": "RESULT", "shape": [3]}], **changes}
    before = model.read_text()
    resp = _change(model, full)
    assert resp.status_code == 400
    assert message in resp.json()["detail"]
    assert model.read_text() == before


def test_a_port_list_held_in_a_variable_is_refused():
    source = "import psyneulink as pnl\nPORTS = ['a']\nm = pnl.TransferMechanism(output_ports=PORTS)\n"
    with pytest.raises(ValueError, match="not a list written in its constructor"):
        add_port(source, {"var_name": "m", "port_kind": "output", "name": "b", "existing": []})


def test_default_variable_is_refused_for_an_input_port():
    source = "import psyneulink as pnl\nm = pnl.TransferMechanism(default_variable=[0, 0])\n"
    with pytest.raises(ValueError, match="default_variable"):
        add_port(source, {"var_name": "m", "port_kind": "input", "name": "b",
                          "existing": [{"name": "InputPort-0", "shape": [2]}]})


def test_a_change_psyneulink_cannot_build_is_not_made(tmp_path):
    # A DDM takes one input: a second input port is written, PsyNeuLink
    # refuses it, and the file goes back as it was, with the reason.
    path = tmp_path / "ddm.py"
    path.write_text("import psyneulink as pnl\nd = pnl.DDM(name='D')\ncomp = pnl.Composition(pathways=[d])\n")
    before = path.read_text()
    resp = _change(path, {"action": "add_port", "var_name": "d", "port_kind": "input",
                          "name": "second", "existing": [{"name": "InputPort-0", "shape": [1]}]})
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert detail.startswith("PsyNeuLink couldn't build the model with this change, so it wasn't made:")
    assert "DDM" in detail
    assert path.read_text() == before


def test_a_build_failure_puts_the_file_back(model, monkeypatch):
    import app.api.routes as routes

    real = routes.load_and_introspect

    def failing(path, **kw):
        model = real(path, **kw)
        model["error"] = "PortError: there are more InputPorts than the function takes"
        return model

    monkeypatch.setattr(routes, "load_and_introspect", failing)
    before = model.read_text()
    resp = _change(model, {"action": "add_port", "var_name": "a", "port_kind": "output",
                           "name": "copy", "existing": [{"name": "RESULT", "shape": [3]}]})
    assert resp.status_code == 400
    detail = resp.json()["detail"]
    assert detail.startswith("PsyNeuLink couldn't build the model with this change, so it wasn't made:")
    assert "more InputPorts" in detail
    assert model.read_text() == before


def test_undo_puts_the_code_back_and_remove_takes_it_out(model):
    """Undo restores the code from before (the page's History keeps it);
    "Remove port" on the added port gives the same code back."""
    before = model.read_text()
    resp = _change(model, {"action": "add_port", "var_name": "a", "port_kind": "input",
                           "name": "cue", "size": 2, "existing": A_INPUTS})
    assert resp.status_code == 200, resp.text
    after = resp.json()["source"]
    assert list_declared_ports(after)["a"] == {"input": ["InputPort-0", "cue"]}

    # Undo: the page sends the code from before back as the model's source.
    undo = client.post("/api/model/save-source", json={"file_path": str(model), "source": before})
    assert undo.status_code == 200, undo.text
    assert model.read_text() == before
    assert [p["name"] for p in _node(load_and_introspect(str(model)), "a")["inputPorts"]] == ["InputPort-0"]

    # Remove port: the input_shapes entry goes with it.
    model.write_text(after)
    resp = _change(model, {"action": "remove_port", "var_name": "a", "port_kind": "input", "name": "cue"})
    assert resp.status_code == 200, resp.text
    assert "a = pnl.TransferMechanism(name='A', input_shapes=[3], input_ports=['InputPort-0'])" in resp.json()["source"]
    assert [p["name"] for p in _node(resp.json()["model"], "a")["inputPorts"]] == ["InputPort-0"]


def test_removing_the_last_declared_port_returns_the_defaults():
    source = "import psyneulink as pnl\nm = pnl.TransferMechanism(name='M', output_ports=['only'])\n"
    out = remove_port(source, {"var_name": "m", "port_kind": "output", "name": "only"})
    assert "m = pnl.TransferMechanism(name='M')" in out


def test_removing_from_a_multiline_list_keeps_its_layout():
    source = (
        "import psyneulink as pnl\n"
        "m = pnl.TransferMechanism(\n"
        "    name='M',\n"
        "    output_ports=[\n"
        "        pnl.RESULT,\n"
        "        {pnl.NAME: 'extra'},\n"
        "        'third',\n"
        "    ],\n"
        ")\n"
    )
    out = remove_port(source, {"var_name": "m", "port_kind": "output", "name": "extra"})
    assert "    output_ports=[\n        pnl.RESULT,\n        'third',\n    ],\n" in out


def test_a_port_the_code_does_not_name_cannot_be_removed(model):
    with pytest.raises(ValueError, match="one of the mechanism's own"):
        remove_port(model.read_text(), {"var_name": "a", "port_kind": "output", "name": "RESULT"})


def test_declared_ports_route():
    source = CONTROL_MODEL.replace("name='Task')", "name='Task', output_ports=['RESULT', {pnl.NAME: 'x'}])")
    listed = client.post("/api/model/declared-ports", json={"source": source}).json()
    assert listed["task"] == {"output": ["RESULT", "x"]}
    assert "ctrl" not in listed  # its control signal is a tuple with no name
    assert client.post("/api/model/declared-ports", json={"source": "x = ("}).json() == {}
