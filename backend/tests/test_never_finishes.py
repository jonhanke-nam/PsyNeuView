"""A run that is certain never to finish isn't started (#799).

Run, stepping (which steps through a run) and Learn, in each execution mode,
are refused with the nodes that cause it, and start again once it is changed.
That each refused model really never finishes is test_schedule_checks.py's.
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import run_time_limit, sandbox
from app.services.executor import learn_model, run_model
from app.services.never_finishes import message

client = TestClient(app)

KINDS = {
    "plain": "comp = pnl.Composition(name='comp', pathways=[[a, b]])",
    "pathway": "comp = pnl.Composition(name='comp')\ncomp.add_backpropagation_learning_pathway([a, b])",
    "autodiff": "comp = pnl.AutodiffComposition(name='comp', pathways=[[a, b]])",
}


@pytest.fixture(autouse=True, scope="module")
def _workers_end_with_the_module():
    yield
    sandbox.shutdown_workers()


@pytest.fixture(autouse=True)
def _stopped_if_it_does_start(monkeypatch):
    monkeypatch.setenv(run_time_limit.RUN_ENV, "60")


def _model(folder, condition, kind="plain", more=""):
    path = folder / "model.py"
    lines = ["import psyneulink as pnl", "a = pnl.TransferMechanism(name='A')", "b = pnl.TransferMechanism(name='B')", KINDS[kind]]
    if condition:
        lines.append(f"comp.scheduler.add_condition(b, pnl.{condition})")
    path.write_text("\n".join([*lines, more]) + "\n")
    return str(path)


def _run(path, trials, mode="Python"):
    return client.post("/api/model/run", json={
        "file_path": path, "composition_name": "comp", "inputs": {"a": [[1.0]] * trials}, "execution_mode": mode})


def _learn(path, trials, epochs=1, mode=None):
    return client.post("/api/model/learn", json={
        "file_path": path, "composition_name": "comp", "inputs": {"a": [[1.0]] * trials}, "targets": {"b": [[1.0]] * trials},
        "epochs": epochs, "learning_rate": 0.1, "execution_mode": mode})


@pytest.mark.parametrize("mode", ["Python", "LLVM"])
def test_a_run_is_refused_and_works_once_fixed(tmp_path, mode):
    r = _run(_model(tmp_path, "Never()"), 1, mode)
    assert r.status_code >= 400
    assert "This model can never finish" in r.text and "The condition on B" in r.text
    r = _run(_model(tmp_path, "AtPass(1)"), 1, mode)
    assert r.status_code == 200, r.text


@pytest.mark.parametrize("kind", ["pathway", "autodiff"])
def test_learning_is_refused_and_works_once_fixed(tmp_path, kind):
    r = _learn(_model(tmp_path, "AtTrial(2)", kind), 3)
    assert r.status_code >= 400 and "This model can never finish" in r.text
    r = _learn(_model(tmp_path, None, kind), 3)
    assert r.status_code == 200, r.text


@pytest.mark.parametrize("kind", ["pathway", "autodiff"])
def test_the_same_without_the_sandbox(tmp_path, kind):
    """Running and learning in this process, the fallback when the sandbox can't be used."""
    def ran(condition):
        path, inputs = _model(tmp_path, condition, kind), {"a": [[1.0]]}
        yield run_model(path, "comp", inputs, use_sandbox=False)
        yield learn_model(path, "comp", inputs, {"b": [[1.0]]}, epochs=1, learning_rate=0.1, use_sandbox=False)

    assert all("This model can never finish" in r["error"] for r in ran("Never()"))
    assert not any(r.get("error") for r in ran(None))


def test_only_a_run_with_more_trials_than_it_can_get_through_is_refused(tmp_path):
    first_only = _model(tmp_path, "AtTrial(0)")
    r = _run(first_only, 2)
    assert r.status_code >= 400
    assert "can't get past trial 1" in r.text and "or run 1 trial" in r.text
    assert _run(first_only, 1).status_code == 200


def test_learning_counts_the_trials_psyneulink_runs_in_a_row(tmp_path):
    """Each epoch starts again at trial 0; an AutodiffComposition does at each
    trial, so it can't get stuck on a later one."""
    pathway = _model(tmp_path, "AtTrial(0)", "pathway")
    r = _learn(pathway, 2)
    assert r.status_code >= 400 and "can't get past trial 1" in r.text
    r = _learn(pathway, 1, epochs=3)
    assert r.status_code == 200, r.text
    r = _learn(_model(tmp_path, "AtTrial(0)", "autodiff"), 2, epochs=2)
    assert r.status_code == 200, r.text


def test_a_model_that_learns_still_opens(tmp_path):
    """PsyNeuLink steps through a trial of an AutodiffComposition to draw its
    PyTorch form. With a nested one, that is how it shows learning, which
    opening the model asks for: it went on for ever."""
    path = tmp_path / "model.py"
    path.write_text(
        "import psyneulink as pnl\n"
        "a = pnl.TransferMechanism(name='A')\n"
        "b = pnl.TransferMechanism(name='B')\n"
        "inner = pnl.AutodiffComposition(name='inner', pathways=[[b]])\n"
        "comp = pnl.AutodiffComposition(name='comp', pathways=[[a, inner]])\n"
        "comp.scheduler.add_condition(inner, pnl.Never())\n")
    r = client.post("/api/model/load", json={"file_path": str(path)})
    assert r.status_code == 200, r.text
    assert {c["name"] for c in r.json()["model"]["compositions"]} == {"comp", "inner"}
    r = client.post("/api/model/show-graph", json={
        "file_path": str(path), "composition_name": "comp", "options": {"show_learning": True, "show_pytorch": True}})
    assert "comp can never finish a trial" in r.text and "The condition on inner" in r.text


def test_a_rule_of_its_own_for_when_a_run_ends_is_respected(tmp_path):
    """The run ends with its first trial, so the second, which would never end, isn't reached."""
    more = "comp.scheduler.termination_conds = {pnl.TimeScale.RUN: pnl.AfterNTrials(1)}"
    r = _run(_model(tmp_path, "AtTrial(0)", more=more), 3)
    assert r.status_code == 200, r.text


def test_what_it_says():
    why = {"composition": "Inner", "path": ["comp"], "nodes": ["A", "B"], "rule": False, "trial": 0}
    assert message(why) == (
        "This model can never finish, so it wasn't run. The conditions on A and B in Inner can't be met in its first trial, "
        "so that trial never ends. Change or remove them in the Inspector, under Scheduling.")
    why = {"composition": "comp", "path": [], "nodes": [], "rule": True, "trial": 2}
    assert message(why) == (
        "This run can't get past trial 2, so it wasn't run. The rule that ends a trial can never be met in trial 3. "
        "Change or remove it in the Inspector, under Scheduling, or run 2 trials.")
