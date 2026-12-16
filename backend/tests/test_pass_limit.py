"""A trial that goes on for ever is stopped after so many passes (#799).

It says which trial, and which nodes it was waiting for; keeps what was
recorded, with the trace of the stopped trial; leaves no mark on the next run;
and changes nothing in a run that ends by itself.
"""

import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import app_settings, pass_limit, sandbox

client = TestClient(app)

# DECISION adds up its input until it reaches 5; RESPONSE waits for that. With
# an input of 0 it never gets there. Nothing says so beforehand.
WAITS = """import psyneulink as pnl

stim = pnl.TransferMechanism(name='STIM')
decision = pnl.IntegratorMechanism(name='DECISION', function=pnl.SimpleIntegrator)
decision.reset_stateful_function_when = pnl.AtTrialStart()
response = pnl.TransferMechanism(name='RESPONSE')
comp = pnl.Composition(name='comp', pathways=[[stim, decision, response]])
comp.scheduler.add_condition(response, pnl.Threshold(decision, 'value', 5, '>='))
"""
RULE = WAITS + "comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: pnl.AfterNCalls(response, 2)}\n"
NESTED = WAITS.replace("name='comp'", "name='INNER'").replace("comp", "inner").replace("INNER", "INNER") + """
cue = pnl.TransferMechanism(name='CUE')
comp = pnl.Composition(name='comp', pathways=[[cue, inner]])
"""


@pytest.fixture(autouse=True, scope="module")
def _workers_end_with_the_module():
    yield
    sandbox.shutdown_workers()


@pytest.fixture(autouse=True)
def _fifty(monkeypatch):
    monkeypatch.setenv(pass_limit.ENV, "50")


def _run(tmp_path, source, inputs, node="stim"):
    path = tmp_path / "model.py"
    path.write_text(source)
    return client.post("/api/model/run", json={
        "file_path": str(path), "composition_name": "comp", "inputs": {node: inputs}, "execution_mode": "Python"})


def test_a_trial_that_never_ends_is_stopped_and_says_what_it_waited_for(tmp_path):
    r = _run(tmp_path, WAITS, [[1.0], [2.0], [0.0], [1.0]])
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["stopped"]["message"] == "Stopped at 50 passes in trial 3, waiting for RESPONSE to run."
    assert (d["stopped"]["trial"], d["stopped"]["total"], d["stopped"]["waitingFor"]) == (3, 4, ["RESPONSE"])
    # The finished trials, and only those, are results; the trace holds the stopped one, too.
    assert d["numTrials"] == len(d["results"]) == 2
    assert len(d["executionTrialBoundaries"]) == 3
    assert d["executionTrace"][d["executionTrialBoundaries"][2]:] == [["STIM"], ["DECISION"]] * 50


def test_the_next_run_is_as_if_it_never_happened(tmp_path):
    good = [[1.0], [2.0]]
    before = _run(tmp_path, WAITS, good).json()
    assert before["stopped"] is None
    assert _run(tmp_path, WAITS, [[0.0]]).json()["stopped"]
    after = _run(tmp_path, WAITS, good).json()
    for key in ("results", "executionTrace", "executionTrialBoundaries", "logs", "stopped"):
        assert json.dumps(after[key]) == json.dumps(before[key]), key


def test_a_rule_of_its_own_names_its_node(tmp_path):
    d = _run(tmp_path, RULE.replace("AfterNCalls(response, 2)", "Threshold(decision, 'value', 5, '>=')"), [[0.0]]).json()
    assert d["stopped"]["message"] == "Stopped at 50 passes in trial 1, waiting for DECISION."


def test_a_nested_one_that_never_ends_is_stopped(tmp_path):
    r = _run(tmp_path, NESTED, [[0.0]], node="cue")
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["stopped"]["composition"] == "INNER" and d["stopped"]["waitingFor"] == ["RESPONSE"]


def test_no_limit_leaves_it_to_the_time_limit(tmp_path, monkeypatch):
    monkeypatch.setenv(pass_limit.ENV, "0")
    monkeypatch.setenv("PSYNEUVIEW_RUN_SECONDS", "5")
    r = _run(tmp_path, WAITS, [[0.0]])
    assert r.status_code == 422 and r.json()["detail"]["run_stopped"] == "time"


def test_learning_that_never_ends_is_stopped(tmp_path):
    path = tmp_path / "model.py"
    path.write_text("""import psyneulink as pnl
a = pnl.TransferMechanism(name='A')
b = pnl.TransferMechanism(name='B')
comp = pnl.Composition(name='comp')
comp.add_backpropagation_learning_pathway([a, b])
comp.scheduler.add_condition(b, pnl.Threshold(a, 'value', 5, '>='))
""")
    r = client.post("/api/model/learn", json={
        "file_path": str(path), "composition_name": "comp", "inputs": {"a": [[9.0], [1.0]]}, "targets": {"b": [[1.0], [1.0]]},
        "epochs": 3, "learning_rate": 0.1})
    assert r.status_code >= 400
    assert "Stopped at 50 passes in trial 2 of epoch 1, waiting for" in r.text


def test_the_setting(tmp_path, monkeypatch):
    monkeypatch.delenv(pass_limit.ENV)
    f = tmp_path / "config.json"
    assert app_settings.get_pass_limit(config_file=f) == app_settings.PASS_LIMIT_DEFAULT
    assert app_settings.set_pass_limit(0, config_file=f) == 0
    assert app_settings.set_pass_limit(5000, config_file=f) == 5000
    for wrong in (9, -1, True, 2_000_000):
        with pytest.raises(ValueError):
            app_settings.set_pass_limit(wrong, config_file=f)
    d = client.get("/api/settings/pass-limit").json()
    assert d["min"] == 10 and d["default"] == app_settings.PASS_LIMIT_DEFAULT
