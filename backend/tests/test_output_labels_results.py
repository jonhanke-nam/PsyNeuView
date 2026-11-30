"""A run's results read by PsyNeuLink output label (#459, step 3).

The fixture's ``colour_name`` has output labels red and warm (both
``[1, 0, 0]``, an ambiguous match) and green; ``color_input`` has red and
green. Each trial result carries ``labels``, one list per output vector, and
``nodeOutputLabels`` gives every labelled node's labels per trial for the
per-trial cards. Labels are read after each trial with
``get_output_labels(context=comp)``, so every trial gets its own label, not
the last one (or the default context's, which the no-context readers give).
"""

from pathlib import Path

import pytest

from app.services.output_labels import attach_output_labels
from app.services.sandbox_worker import task_run

MODEL = str(Path(__file__).parent / "fixtures" / "value_labels.py")
INPUTS = {
    "color_input": ["red", "green", "blue", [0.5, 0, 0]],
    "task_demand": [[[1, 0], [1]]] * 4,
}
# Per trial: colour_name's labels. red and warm share a value; blue and
# [0.5, 0, 0] match no label.
EXPECTED = [["red", "warm"], ["green"], [], []]


def _check(result):
    assert "error" not in result, result.get("error")
    names = result["outputNames"]
    at = names.index("colour_name")
    assert [r["labels"][at] for r in result["results"]] == EXPECTED
    # Outputs without labels get an empty list, never a guess.
    for r in result["results"]:
        assert all(r["labels"][i] == [] for i, n in enumerate(names) if n != "colour_name")
        assert len(r["labels"]) == len(r["output"])
        # Ragged outputs come back as plain numbers, never as array text.
        assert all(isinstance(x, float) for vec in r["output"] for x in vec)
    return result


def test_sandbox_run_reads_each_trials_output_label():
    result = _check(task_run({"file_path": MODEL, "composition_name": "value_labels", "inputs": INPUTS}))
    by_node = result["nodeOutputLabels"]
    assert by_node["colour_name"] == [[e] for e in EXPECTED]
    # color_input's own output labels (red, green only).
    assert by_node["color_input"] == [[["red"]], [["green"]], [[]], [[]]]
    assert "response" not in by_node and "task_demand" not in by_node


def test_in_process_run_reads_each_trials_output_label():
    from app.services.executor import run_model

    result = _check(run_model(MODEL, "value_labels", INPUTS, use_sandbox=False))
    assert result["nodeOutputLabels"]["colour_name"][0] == [["red", "warm"]]


def test_without_the_per_trial_hook_results_are_matched_to_labels():
    # Compiled modes never call call_after_trial: the result rows are matched
    # to the labels the way PsyNeuLink matches them, and there are no
    # per-node labels (only the outputs' values are known per trial).
    from app.services.sandbox_worker import load_module, _resolve_composition, trial_array

    module = load_module(MODEL, reset_registry=True)
    comp = _resolve_composition(module, "value_labels")
    comp.run(inputs={
        module.color_input: [trial_array(v) for v in INPUTS["color_input"]],
        module.task_demand: [trial_array(v) for v in INPUTS["task_demand"]],
    })
    rows = list(comp.results)
    trial_results = [{"trial": i, "output": r} for i, r in enumerate(rows)]
    extra = attach_output_labels(comp, trial_results, None, rows)
    assert extra == {}
    assert [r["labels"][-1] for r in trial_results] == EXPECTED


def test_a_model_without_output_labels_adds_nothing():
    result = task_run({
        "file_path": str(Path(__file__).parent / "fixtures" / "standard_simple.py"),
        "composition_name": "standard_simple",
        "inputs": {"input_node": [[1, 0]]},
    })
    assert "error" not in result, result.get("error")
    assert "nodeOutputLabels" not in result
    assert "labels" not in result["results"][0]


@pytest.mark.parametrize("value, expected", [([1.0000001, 0, 0], ["red", "warm"]), ([1, 0], [])])
def test_matching_follows_psyneulink(value, expected):
    from app.services.output_labels import _matches

    entries = [{"label": "red", "value": [1, 0, 0]}, {"label": "warm", "value": [1, 0, 0]}]
    assert _matches(value, entries) == expected
