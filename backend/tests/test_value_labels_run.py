"""PsyNeuLink labels as Run and Learn inputs (#459, step 2).

The Run panel sends a label as the text itself (``{"color_input": ["red"]}``)
and PsyNeuLink swaps it for the port's value. These tests check that a run
with labels gives exactly the results of the same run written in numbers,
for the port-0 shorthand, labels per port, and labels mixed with numbers,
through both execution paths (the sandbox worker and the in-process
executor). Learn takes label inputs the same way; its targets are turned
into numbers by PsyNeuView before they are sent, because PsyNeuLink rejects
a label target as "must be numeric".
"""

from pathlib import Path

import numpy as np
import pytest

from app.services.sandbox_worker import task_learn, task_run, to_json, trial_array

FIXTURES = Path(__file__).parent / "fixtures"
RUN_MODEL = str(FIXTURES / "value_labels.py")
LEARN_MODEL = str(FIXTURES / "value_labels_learning.py")

LABELLED = {
    # Shorthand labels, one per trial, always a list (a bare string fails).
    "color_input": ["red", "blue", [0, 1, 0]],
    # Per port: a label per port, or a label beside numbers.
    "task_demand": [["name_colour", "on"], [[0, 1], "off"], ["name_word", [1]]],
}
NUMERIC = {
    "color_input": [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
    "task_demand": [[[1, 0], [1]], [[0, 1], [0]], [[0, 1], [1]]],
}


def _outputs(result):
    assert "error" not in result, result.get("error")
    return to_json(result["results"])


def test_trial_array_passes_labels_through():
    assert trial_array("red") == "red"
    one = trial_array(["left", [1, 0]])
    assert one[0] == "left"
    np.testing.assert_array_equal(one[1], [1.0, 0.0])
    np.testing.assert_array_equal(trial_array([1, 0]), [1.0, 0.0])


def test_run_with_labels_equals_run_with_numbers():
    labelled = task_run({"file_path": RUN_MODEL, "composition_name": "value_labels", "inputs": LABELLED})
    numeric = task_run({"file_path": RUN_MODEL, "composition_name": "value_labels", "inputs": NUMERIC})
    assert _outputs(labelled) == _outputs(numeric)
    assert len(_outputs(labelled)) == 3


def test_in_process_run_with_labels_equals_numbers():
    from app.services.executor import run_model

    labelled = run_model(RUN_MODEL, "value_labels", LABELLED, use_sandbox=False)
    numeric = run_model(RUN_MODEL, "value_labels", NUMERIC, use_sandbox=False)
    assert "error" not in labelled, labelled.get("error")
    assert to_json(labelled["results"]) == to_json(numeric["results"])


def test_unknown_label_is_refused_by_psyneulink():
    # PsyNeuView flags this before the run; PsyNeuLink's own refusal is the
    # backstop when an input reaches it anyway.
    with pytest.raises(Exception, match="purple"):
        task_run({
            "file_path": RUN_MODEL,
            "composition_name": "value_labels",
            "inputs": {"color_input": ["purple"], "task_demand": [[[1, 0], [1]]]},
        })


def test_learn_with_label_inputs_equals_numbers():
    # Targets arrive as numbers: the Learn panel converts a target label.
    targets = {"answer": [[1, 0], [0, 1]]}
    base = {"file_path": LEARN_MODEL, "composition_name": "value_labels_learning", "epochs": 3}
    labelled = task_learn({**base, "inputs": {"colour": ["red", "blue"]}, "targets": targets})
    numeric = task_learn({**base, "inputs": {"colour": [[1, 0, 0], [0, 0, 1]]}, "targets": targets})
    assert "error" not in labelled, labelled.get("error")
    assert to_json(labelled["results"]) == to_json(numeric["results"])
    assert labelled["finalLoss"] == pytest.approx(numeric["finalLoss"])
