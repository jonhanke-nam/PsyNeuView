"""A trial that goes on for ever is stopped after so many passes (#799).

It says which trial, and which nodes it was waiting for; keeps what was
recorded, with the trace of the stopped trial; leaves no mark on the next run;
and changes nothing in a run that ends by itself.
"""

import json
import os
import re
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import psyneulink as pnl
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import app_settings, pass_limit, sandbox
from app.services.schedule_reader import read_schedules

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


def test_a_limit_in_the_model_as_high_as_this_one_ends_the_trial_itself(tmp_path):
    """"Add a limit" starts from the same number: the run finishes, and isn't called stopped."""
    own = WAITS + "comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: pnl.Any(pnl.AllHaveRun(), pnl.AfterNPasses(50))}\n"
    rep = _run(tmp_path, own, [[0.0], [0.0]])
    assert rep.status_code == 200, rep.text
    assert not rep.json().get("stopped")
    assert len(rep.json()["executionTrace"]) == 200  # two trials of 50 passes, of STIM and DECISION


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


# ── "This trial has no limit" (scheduleChecks.ts: noLimit) ──────────────

_TRANSFER = ("pnl.TransferMechanism(name='D', integrator_mode=True, integration_rate=0.1, termination_measure=np.max, "
             "termination_threshold=5.0, termination_comparison_op='>='{})")
_STEPS = ", execute_until_finished=False"
_DDM = "pnl.DDM(name='D', function=pnl.DriftDiffusionIntegrator(noise=0.0, threshold=5.0){})"
_ADDS = "pnl.IntegratorMechanism(name='D', function=pnl.SimpleIntegrator)"
_UP = "pnl.Threshold(d, 'value', 5, '>=')"

#: name: what D is, R's condition, the trial's rule. D's input is 0, so it never gets to its threshold.
NO_LIMIT = {
    "a threshold": (_ADDS, _UP, None),
    "a threshold or a number of passes": (_ADDS, f"pnl.Any({_UP}, pnl.AfterNPasses(9))", None),
    "a threshold and a number of passes": (_ADDS, f"pnl.All({_UP}, pnl.AfterNPasses(9))", None),
    "until a threshold": (_ADDS, f"pnl.Not({_UP})", None),
    "either of two thresholds": (_ADDS, f"pnl.Any({_UP}, pnl.Threshold(d, 'value', -5, '<='))", None),
    "a threshold on a count": (_ADDS, "pnl.Threshold(d, 'num_executions_before_finished', 5, '>=')", None),
    "a rule on a threshold": (_ADDS, None, _UP),
    "a rule on a threshold, with a limit": (_ADDS, None, f"pnl.Any({_UP}, pnl.AfterNPasses(9))"),
    "the default rule, with a limit": (_ADDS, _UP, "pnl.Any(pnl.AllHaveRun(), pnl.AfterNPasses(9))"),
    "a rule on another node": (_ADDS, _UP, "pnl.AfterNCalls(d, 3)"),
    "finished, a node that steps": (_TRANSFER.format(_STEPS), "pnl.WhenFinished(d)", None),
    "finished, a node that goes on by itself": (_TRANSFER.format(", max_executions_before_finished=20"), "pnl.WhenFinished(d)", None),
    "finished, a node with no threshold": ("pnl.TransferMechanism(name='D')", "pnl.WhenFinished(d)", None),
    "finished, a node that counts": (
        "pnl.TransferMechanism(name='D', integrator_mode=True, termination_threshold=5, "
        "termination_measure=pnl.TimeScale.TRIAL, execute_until_finished=False)", "pnl.WhenFinished(d)", None),
    "finished, a DDM that steps": (_DDM.format(_STEPS), "pnl.WhenFinished(d)", None),
    "finished, a DDM that solves it": ("pnl.DDM(name='D', function=pnl.DriftDiffusionAnalytical)", "pnl.WhenFinished(d)", None),
    "any finished": (_DDM.format(_STEPS), "pnl.WhenFinishedAny(d, s)", None),
    "all finished": (_DDM.format(_STEPS), "pnl.WhenFinishedAll(d, s)", None),
}
FIXTURE = Path(__file__).resolve().parents[2] / "frontend/src/utils/__fixtures__/noLimitCases.json"


class _Enough(Exception):
    pass


def _try(decision, on_r, rule):
    """The schedule as the page gets it, and whether a trial ended within 60 passes."""
    space = {"pnl": pnl, "np": np}
    source = f"d = {decision}\ns = pnl.TransferMechanism(name='S')\nr = pnl.TransferMechanism(name='R')\n"
    source += "comp = pnl.Composition(name='comp', pathways=[[s, d, r]])\n"
    if on_r:
        source += f"comp.scheduler.add_condition(r, {on_r})\n"
    if rule:
        source += f"comp.scheduler.termination_conds = {{pnl.TimeScale.TRIAL: {rule}}}\n"
    exec(source, space)  # noqa: S102 - the cases above
    comp = space["comp"]
    schedules = read_schedules(pnl, SimpleNamespace(**space), {"comp": comp}, source, {}, {"comp": "comp", "D": "d", "S": "s", "R": "r"})
    passes = []

    def count():
        passes.append(1)
        if len(passes) > 60:
            raise _Enough

    try:
        comp.run(inputs={space["s"]: [[0.0]]}, call_after_pass=count)
    except _Enough:
        pass
    # PsyNeuLink numbers names used before in this process: S-14.
    schedules = json.loads(re.sub(r"\b([SDR])-\d+\b", r"\1", json.dumps(schedules)))
    return {"schedules": schedules, "ended": len(passes) <= 60}


def test_what_has_no_limit_matches_real_runs():
    """The page holds its note to these (scheduleChecks.test.ts): it is said of
    none that ended though the value was never reached."""
    found = {name: _try(*case) for name, case in NO_LIMIT.items()}
    if os.environ.get("PNV_WRITE_CASES"):
        FIXTURE.write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in found.items()) + "\n}\n")
    kept = json.loads(FIXTURE.read_text())
    assert {n: c["ended"] for n, c in found.items()} == {n: c["ended"] for n, c in kept.items()}
    assert {n: c["schedules"][0]["nodes"] for n, c in found.items()} == {n: c["schedules"][0]["nodes"] for n, c in kept.items()}
