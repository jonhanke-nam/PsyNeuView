"""PsyNeuLink's value labels reach the Inspector, per port (#459).

A Mechanism's ``input_labels_dict`` / ``output_labels_dict`` name whole port
values (``params={pnl.INPUT_LABELS_DICT: {...}}``). Introspection returns
them as ``labelsDicts``: one group per port, each a list of label and value,
with the port-0 shorthand turned into an explicit port and flagged.
"""

from pathlib import Path

import numpy as np

from app.services.introspector import _load_and_introspect_inprocess
from app.services.sandbox_worker import task_introspect
from app.services.value_labels import labels_dicts

FIXTURE = Path(__file__).parent / "fixtures" / "value_labels.py"


def _nodes(result):
    assert "error" not in result, result.get("error")
    return {n["name"]: n for c in result["compositions"] for n in c["nodes"]}


def _check(nodes):
    color = nodes["color_input"]["labelsDicts"]
    [color_in] = color["input"]
    assert color_in["portIndex"] == 0
    assert color_in["portName"] == "InputPort-0"
    assert color_in["fromShorthand"] is True
    assert color_in["labels"] == [
        {"label": "red", "value": [1, 0, 0]},
        {"label": "green", "value": [0, 1, 0]},
        {"label": "blue", "value": [0, 0, 1]},
    ]
    [color_out] = color["output"]
    assert color_out["fromShorthand"] is True
    assert [e["label"] for e in color_out["labels"]] == ["red", "green"]

    task = nodes["task_demand"]["labelsDicts"]
    assert task["output"] == []
    red, word = task["input"]
    assert (red["portIndex"], red["portName"], red["fromShorthand"]) == (0, "RED_task", False)
    assert red["labels"] == [
        {"label": "name_colour", "value": [1, 0]},
        {"label": "name_word", "value": [0, 1]},
    ]
    # Keyed by index 1 in the model; the port's name is filled in.
    assert (word["portIndex"], word["portName"], word["fromShorthand"]) == (1, "WORD_task", False)
    assert word["labels"] == [{"label": "on", "value": [1]}, {"label": "off", "value": [0]}]

    # No labels, no field; and the raw dictionaries stay out of params.
    assert "labelsDicts" not in nodes["response"]
    for node in nodes.values():
        assert "input_labels_dict" not in node["params"]
        assert "output_labels_dict" not in node["params"]


def test_sandbox_introspection_returns_labels_per_port():
    _check(_nodes(task_introspect({"file_path": str(FIXTURE)})))


def test_in_process_introspection_returns_labels_per_port():
    _check(_nodes(_load_and_introspect_inprocess(str(FIXTURE))))


class _Port:
    def __init__(self, name):
        self.name = name


class _Mech:
    """Stands in for a Mechanism: just the attributes labels_dicts reads."""

    def __init__(self, input_dict, output_dict=None, inputs=("A", "B"), outputs=("OUT",)):
        self.input_labels_dict = input_dict
        self.output_labels_dict = output_dict or {}
        self.input_ports = [_Port(n) for n in inputs]
        self.output_ports = [_Port(n) for n in outputs]


def test_values_that_are_not_plain_numbers_are_sent_as_text():
    found = labels_dicts(_Mech({
        "arr": np.array([[1.5, 2]]),
        "nan": [float("nan")],
        "odd": [object()],
        7: [[1]],
    }))
    [group] = found["input"]
    by_label = {e["label"]: e for e in group["labels"]}
    assert by_label["arr"] == {"label": "arr", "value": [[1.5, 2.0]]}
    assert by_label["nan"]["value"] is None and "nan" in by_label["nan"]["valueText"]
    assert by_label["odd"]["value"] is None and "object" in by_label["odd"]["valueText"]
    assert by_label["7"]["value"] == [[1]]


def test_mixed_and_unknown_keys_follow_psyneulink():
    found = labels_dicts(_Mech({
        "B": {"x": [1]},
        "NOPE": {"y": [2]},
        "plain": [3],  # PsyNeuLink merges a plain entry into port 0
    }))
    groups = found["input"]
    assert [(g["portIndex"], g["portName"], g["fromShorthand"]) for g in groups] == [
        (0, "A", True),
        (1, "B", False),
        (None, None, False),
    ]
    assert groups[2]["portKey"] == "NOPE"


def test_no_labels_returns_none():
    assert labels_dicts(_Mech({})) is None
    assert labels_dicts(_Mech(None)) is None
