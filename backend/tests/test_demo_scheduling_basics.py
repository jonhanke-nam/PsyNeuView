"""The Scheduling Basics demo does what its walkthrough says (#770).

The walkthrough says: the evidence runs each time the stimulus has run two
more times, so a trial runs the stimulus twice, then the evidence, then the
response; a condition added to the response the way the
form starts it, "after evidence has run 1 time", leaves that so; and with the
evidence set to Never, the model can never finish and isn't run. This pins
those, so a PsyNeuLink change fails here by name.
"""

import runpy
import shutil
from pathlib import Path

import psyneulink as pnl

from app.services import schedule_writer
from app.services.executor import run_model
from app.services.introspector import load_and_introspect
from app.services.model_dirs import _format_title

DEMO = Path(__file__).parent.parent / "demos" / "scheduling_basics.py"
CONDITION = "pnl.EveryNCalls(stimulus, 2)"


def _passes(path):
    """Each pass of one trial: the nodes that ran in it."""
    pnl.clear_registry()
    comp = runpy.run_path(str(path))["comp"]
    comp.run(inputs={comp.nodes[0]: [[1.0]]})
    record = comp.scheduler.execution_list[comp.default_execution_id]
    return [sorted(n.name for n in step) for step in record]


def test_its_title_and_condition():
    assert _format_title(DEMO.stem) == "Scheduling Basics"
    model = load_and_introspect(str(DEMO), use_sandbox=False)
    (only,) = model["schedules"][0]["conditions"]
    assert only["owner"] == "evidence" and only["editable"]
    assert only["condition"]["type"] == "EveryNCalls"
    assert only["condition"]["args"] == {"dependency": {"node": "stimulus", "varName": "stimulus"}, "n": 2}


def test_a_trial_runs_the_stimulus_twice_then_the_others():
    assert _passes(DEMO) == [["stimulus"], ["stimulus"], ["evidence"], ["response"]]


def test_the_condition_the_form_starts_with_changes_nothing(tmp_path):
    path = tmp_path / DEMO.name
    path.write_text(schedule_writer.apply(DEMO.read_text(), {
        "action": "set_condition", "composition": "comp", "owner_var": "response",
        "condition": {"type": "AfterNCalls", "args": {"dependency": "evidence", "n": 1}},
    }))
    assert _passes(path) == _passes(DEMO)


def test_set_to_never_it_can_never_finish_and_isnt_run(tmp_path):
    path = tmp_path / DEMO.name
    shutil.copy(DEMO, path)
    path.write_text(DEMO.read_text().replace(CONDITION, "pnl.Never()"))
    result = run_model(str(path), "comp", {"stimulus": [[1.0]]}, use_sandbox=False)
    assert "This model can never finish" in result["error"]
