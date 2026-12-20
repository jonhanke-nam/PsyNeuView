"""Run plots, rc5 (#615): what a run and a training send for the plots.

- A node's log carries what the model logs itself besides ``value``
  (Botvinick's ``DECISION ENERGY``), and PsyNeuLink's Pass and Time_step.
- A training's progress carries each epoch's outputs while they are few,
  for accuracy by epoch and outputs against targets in Learn.
"""

import numpy as np
import pytest

from app.services.pathway_learning import EPOCH_OUTPUTS_LIMIT, epoch_outputs
from app.services.sandbox_worker import node_log_reply

MODEL = '''
import psyneulink as pnl
a = pnl.TransferMechanism(name="a", input_shapes=2)
b = pnl.TransferMechanism(
    name="b", input_shapes=2,
    output_ports=[pnl.RESULT, {pnl.NAME: "ENERGY", pnl.VARIABLE: (pnl.OWNER_VALUE, 0),
                               pnl.FUNCTION: pnl.Energy(input_shapes=2)}],
)
b.log.set_log_conditions("ENERGY")
comp = pnl.Composition(name="comp", pathways=[[a, b]])
'''


def test_a_log_entry_keeps_the_models_own_items_and_within_trial_time():
    entry = {
        "Run": np.array([[0], [0]]),
        "Trial": np.array([[0], [1]]),
        "Pass": np.array([[0], [0]]),
        "Time_step": np.array([[1], [1]]),
        "value": np.array([[[1.0]], [[2.0]]]),
        "DECISION ENERGY": np.array([[0.5], [None]], dtype=object),
    }
    reply = node_log_reply(entry, lambda v: np.asarray(v).tolist())
    assert reply["trials"] == [0, 1]
    assert reply["passes"] == [0, 0]
    assert reply["timeSteps"] == [1, 1]
    assert reply["values"] == [[[1.0]], [[2.0]]]
    assert reply["items"] == {"DECISION ENERGY": [[0.5], [None]]}


def test_a_log_entry_with_value_only_has_no_items():
    reply = node_log_reply({"Trial": np.array([[0]]), "value": np.array([[[1.0]]])}, lambda v: v.tolist())
    assert "items" not in reply and "passes" not in reply


def test_epoch_outputs_are_the_last_trials_as_numbers():
    results = [[[9.0]], [[0.1]], [[0.9]]]
    assert epoch_outputs(results, 2) == [[[0.1]], [[0.9]]]
    assert epoch_outputs(results, 4) is None
    assert epoch_outputs([[np.zeros(EPOCH_OUTPUTS_LIMIT + 1)]], 1) is None
    assert epoch_outputs([[[float("nan")]]], 1) is None


def test_a_run_reports_an_item_the_model_logs(tmp_path):
    pytest.importorskip("psyneulink")
    from app.services.executor import run_model

    model = tmp_path / "logs_energy.py"
    model.write_text(MODEL)
    r = run_model(str(model), "comp", {"a": [[1.0, 0.0], [0.0, 1.0]]}, use_sandbox=False)
    assert "error" not in r, r
    b = r["logs"]["b"]
    assert b["trials"] == [0, 1]
    assert len(b["items"]["ENERGY"]) == 2
    assert all(v is not None for v in b["items"]["ENERGY"])
    assert b["passes"] == [0, 0]


@pytest.mark.parametrize("demo, comp, inputs, targets", [
    ("xor_learning.py", "xor_comp", {"input": [[0, 0], [0, 1], [1, 0], [1, 1]]}, {"output": [[0], [1], [1], [0]]}),
])
def test_a_streamed_training_sends_each_epochs_outputs(demo, comp, inputs, targets, capsys):
    pytest.importorskip("psyneulink")
    import json
    from pathlib import Path

    from app.services.jobs import PROGRESS_MARKER
    from app.services.sandbox_worker import task_learn

    path = Path(__file__).parent.parent / "demos" / demo
    result = task_learn({
        "file_path": str(path), "composition_name": comp, "inputs": inputs, "targets": targets,
        "epochs": 2, "stream_progress": True,
    })
    assert "error" not in result, result
    events = [json.loads(line[len(PROGRESS_MARKER):]) for line in capsys.readouterr().out.splitlines()
              if line.startswith(PROGRESS_MARKER) and '"epoch"' in line]
    assert [e["epoch"] for e in events] == [1, 2]
    assert all(len(e["outputs"]) == 4 for e in events)
