"""Add a controller to a composition (#658).

"Add a controller to this composition…" writes PsyNeuLink's own
``comp.add_controller(pnl.OptimizationControlMechanism(...))``. Each test
writes one through the structural-edit path, then loads it the way the app
does and runs it, so the code written is code PsyNeuLink accepts. The run
reports the controller's chosen value per trial (``controlAllocations``).
"""

import tempfile
from pathlib import Path

import pytest

from app.services.controller_writer import controller_code
from app.services.executor import run_model
from app.services.file_writer import apply_structural_change
from app.services.introspector import load_and_introspect

DDM_MODEL = """import psyneulink as pnl

# Mechanisms
stim = pnl.TransferMechanism(name='STIM')
decision = pnl.DDM(
    name='DECISION',
    function=pnl.DriftDiffusionAnalytical(),
    output_ports=[pnl.DECISION_VARIABLE, pnl.RESPONSE_TIME, pnl.PROBABILITY_UPPER_THRESHOLD],
)

# Compositions
comp = pnl.Composition(name='comp', pathways=[[stim, decision]])

inputs = {stim: [[0.5], [1.0], [0.25]]}
"""

STROOP = Path(__file__).resolve().parents[1] / "demos" / "stroop_with_control.py"


@pytest.fixture
def model(tmp_path):
    def write(text):
        path = tmp_path / "model.py"
        path.write_text(text)
        return str(path)
    return write


def _comp(model_dict, name):
    return next(c for c in model_dict["compositions"] if c.get("varName") == name or c.get("name") == name)


THRESHOLD = {
    "action": "set_controller",
    "composition": "comp",
    "monitor": [{"node": "decision", "port": "PROBABILITY_UPPER_THRESHOLD"}],
    "control_signals": [{"node": "decision", "parameter": "threshold", "values": [0.5, 1, 2]}],
    "objective": "default",
    "direction": "maximize",
    "search": "grid",
}


def test_ddm_threshold_controller_is_written_loads_and_runs(model):
    """A DDM-threshold controller: written, read back, run; the run shows the
    threshold chosen on each trial, one of the values offered."""
    path = model(DDM_MODEL)
    source = apply_structural_change(path, THRESHOLD)
    assert "comp.add_controller(comp_controller)" in source
    assert "pnl.ControlSignal(modulates=('threshold', decision), allocation_samples=[0.5, 1.0, 2.0])" in source
    assert "function=pnl.GridSearch(direction=pnl.MAXIMIZE)" in source

    loaded = load_and_introspect(path)
    assert not loaded.get("error"), loaded.get("error")
    ctrl = _comp(loaded, "comp")["controller"]
    assert ctrl["mechanism"]["varName"] == "comp_controller"
    settings = ctrl["settings"]
    assert settings["objective"] == "default"
    assert settings["direction"] == "maximize"
    assert settings["search"] == "GridSearch"
    assert settings["monitored"] == [
        {"node": "DECISION", "nodeVar": "decision", "port": "PROBABILITY_UPPER_THRESHOLD"},
    ]
    assert settings["controlSignals"] == [
        {"node": "DECISION", "nodeVar": "decision", "parameter": "threshold", "values": [0.5, 1.0, 2.0]},
    ]
    # With no objective mechanism the monitored output goes straight into
    # the controller, as show_graph draws it.
    assert [(p["sender"]["mechanism"], p["sender"]["port"], p["receiver"]["mechanism"]) for p in ctrl["monitorProjections"]] == [
        ("DECISION", "PROBABILITY_UPPER_THRESHOLD", "comp_controller"),
    ]

    # The app's own (sandboxed) run, and the in-process one, report the same.
    result = run_model(path, "comp", {"stim": [[0.5], [1.0], [0.25]]})
    assert not result.get("error"), result.get("error")
    inprocess = run_model(path, "comp", {"stim": [[0.5], [1.0], [0.25]]}, use_sandbox=False)
    assert inprocess["controlAllocations"] == result["controlAllocations"]
    allocations = result["controlAllocations"]
    assert allocations["signals"][0]["node"] == "DECISION"
    assert allocations["signals"][0]["parameter"] == "threshold"
    assert len(allocations["values"]) == 3
    # The probability of the upper threshold is highest with the lowest bound
    # for positive drift: every chosen threshold is one of the values offered.
    assert all(row[0] in (0.5, 1.0, 2.0) for row in allocations["values"])


def test_reward_rate_objective_with_a_range(model):
    """Reward rate (the first monitored value divided by the second), with
    the threshold searched over a range: written as PsyNeuLink's
    ObjectiveMechanism and SampleSpec, and it runs."""
    path = model(DDM_MODEL)
    apply_structural_change(path, {
        **THRESHOLD,
        "monitor": [
            {"node": "decision", "port": "PROBABILITY_UPPER_THRESHOLD"},
            {"node": "decision", "port": "RESPONSE_TIME"},
        ],
        "control_signals": [
            {"node": "decision", "parameter": "threshold", "range": {"start": 0.5, "stop": 2, "step": 0.5}},
        ],
        "objective": "ratio",
    })
    source = Path(path).read_text()
    assert "pnl.SampleSpec(start=0.5, stop=2.0, step=0.5)" in source
    assert "exponents=[[1], [-1]]" in source

    loaded = load_and_introspect(path)
    assert not loaded.get("error"), loaded.get("error")
    settings = _comp(loaded, "comp")["controller"]["settings"]
    assert settings["objective"] == "ratio"
    assert settings["controlSignals"][0]["range"] == {"start": 0.5, "stop": 2.0, "step": 0.5}

    result = run_model(path, "comp", {"stim": [[0.5], [1.0]]}, use_sandbox=False)
    assert not result.get("error"), result.get("error")
    assert len(result["controlAllocations"]["values"]) == 2


def test_stroop_controller_is_replaced_and_runs(model):
    """Stroop with control: "Edit controller…" replaces the model's own
    ControlMechanism with an OptimizationControlMechanism setting the task
    layer's gain, in one write, and the model runs with it."""
    path = model(STROOP.read_text())
    source = apply_structural_change(path, {
        "action": "set_controller",
        "composition": "Stroop_model",
        "monitor": [{"node": "output"}],
        "control_signals": [{"node": "task", "parameter": "gain", "values": [0.5, 1, 1.5]}],
        "objective": "sum",
        "direction": "minimize",
        "search": "grid",
    })
    # The old controller's declaration and add_controller call are gone; the
    # new one keeps its variable name.
    assert source.count("add_controller(") == 1
    assert "pnl.ControlMechanism(name='CONTROL'" not in source
    assert "control = pnl.OptimizationControlMechanism(" in source
    assert "Stroop_model.add_controller(control)" in source
    assert "function=pnl.Reduce(operation=pnl.SUM)" in source

    loaded = load_and_introspect(path)
    assert not loaded.get("error"), loaded.get("error")
    settings = _comp(loaded, "Stroop_model")["controller"]["settings"]
    assert settings["objective"] == "sum"
    assert settings["direction"] == "minimize"
    assert settings["controlSignals"][0]["parameter"] == "gain"

    red, green = [1, 0], [0, 1]
    result = run_model(
        path, "Stroop_model",
        {"color_input": [red, red], "word_input": [green, green], "task_input": [red, red]},
        use_sandbox=False,
    )
    assert not result.get("error"), result.get("error")
    assert [row[0] in (0.5, 1.0, 1.5) for row in result["controlAllocations"]["values"]] == [True, True]


def test_stroop_hand_written_controller_is_described(model):
    """A controller written by hand (the Stroop demo's ControlMechanism with an
    Energy objective) is described for "Edit controller…", its objective as
    'other' so the dialog can say it will be replaced."""
    loaded = load_and_introspect(model(STROOP.read_text()))
    ctrl = _comp(loaded, "Stroop_model")["controller"]
    assert ctrl["mechanism"]["varName"] == "control"
    settings = ctrl["settings"]
    assert settings["objective"] == "other"
    assert settings["objectiveFunction"] == "Energy"
    assert settings["monitored"][0]["nodeVar"] == "output"
    signal = settings["controlSignals"][0]
    assert (signal["node"], signal["nodeVar"], signal["parameter"]) == ("TASK", "task", "gain")


def test_remove_controller_restores_the_file(model):
    """Adding then removing a controller gives back the file it started as,
    and a model with no controller has nothing to remove."""
    path = model(DDM_MODEL)
    apply_structural_change(path, THRESHOLD)
    after = apply_structural_change(path, {"action": "remove_controller", "composition": "comp"})
    assert after.strip() == DDM_MODEL.strip()
    with pytest.raises(ValueError, match="no controller"):
        apply_structural_change(path, {"action": "remove_controller", "composition": "comp"})


def test_remove_keeps_a_controller_used_elsewhere(model):
    """Only the add_controller call goes when the controller's variable is
    used by other code too; its declaration stays."""
    path = model(DDM_MODEL)
    apply_structural_change(path, THRESHOLD)
    Path(path).write_text(Path(path).read_text() + "print(comp_controller.name)\n")
    after = apply_structural_change(path, {"action": "remove_controller", "composition": "comp"})
    assert "add_controller" not in after
    assert "comp_controller = pnl.OptimizationControlMechanism(" in after


@pytest.mark.parametrize("bad, message", [
    ({"monitor": []}, "monitor"),
    ({"control_signals": []}, "control"),
    ({"control_signals": [{"node": "decision", "parameter": "threshold", "values": []}]}, "values to try"),
    ({"control_signals": [{"node": "decision", "parameter": "x'); import os; ('", "values": [1]}]}, "isn't a name"),
    ({"monitor": [{"node": "nowhere"}]}, "isn't a variable"),
    ({"objective": "ratio"}, "exactly two"),
    ({"control_signals": [{"node": "decision", "parameter": "threshold",
                           "range": {"start": 0, "stop": 1e6, "step": 1}}]}, "combinations"),
])
def test_refuses_what_it_cannot_write(model, bad, message):
    """What can't be written as working PsyNeuLink is refused with a reason,
    and the file is left as it was."""
    path = model(DDM_MODEL)
    with pytest.raises(ValueError, match=message):
        apply_structural_change(path, {**THRESHOLD, **bad})
    assert Path(path).read_text() == DDM_MODEL


def test_spelling_follows_the_files_import():
    """Under ``from psyneulink import *`` the code has no ``pnl.`` prefix."""
    code = controller_code("comp", "ctl", {**THRESHOLD}, prefix="")
    assert "ctl = OptimizationControlMechanism(" in code
    assert "GridSearch(direction=MAXIMIZE)" in code


def test_dialog_written_controller_loads_and_runs_with_no_warnings(model, tmp_path):
    """No warning badge for a controller the dialog wrote: the load does not
    call it an orphan mechanism (a controller is in comp.controller, not
    comp.nodes), and a run drops PsyNeuLink's known-harmless GridSearch
    notice (objective_function and aggregation_function not given: the
    controller supplies them, as in PsyNeuLink's own examples)."""
    from fastapi.testclient import TestClient

    from app.main import app

    path = model(DDM_MODEL)
    apply_structural_change(path, THRESHOLD)
    loaded = load_and_introspect(path)
    assert not loaded.get("error"), loaded.get("error")
    assert loaded["diagnostics"]["warnings"] == []

    response = TestClient(app).post("/api/model/run", json={
        "file_path": path, "composition_name": "comp", "inputs": {"stim": [[0.5], [1.0]]},
    })
    assert response.status_code == 200, response.text
    body = response.json()
    assert "controllerSearch" not in body
    shown = (body.get("model_warnings") or {}).get("shown", [])
    assert [w["message"] for w in shown] == []


def test_known_harmless_notice_kept_for_a_hand_written_controller():
    """Only a controller PsyNeuView wrote has the notice dropped; for one
    written by hand it is left for the modeller to see."""
    from app.services.controller_writer import drop_known_harmless_warnings

    notice = {"message": "The following arg(s) were not specified for GridSearch Function-0: "
                         "objective_function, aggregation_function -- using default(s)"}
    search = {"controller": "ctl", "function": "GridSearch Function-0"}
    hand = "ctl = pnl.OptimizationControlMechanism(name='ctl', function=pnl.GridSearch())\n"
    ours = controller_code("comp", "ctl", THRESHOLD)
    assert drop_known_harmless_warnings([notice], search, hand) == [notice]
    assert drop_known_harmless_warnings([notice], search, ours) == []
    other = {"message": "Something PsyNeuLink wants the modeller to know"}
    assert drop_known_harmless_warnings([notice, other], search, ours) == [other]
