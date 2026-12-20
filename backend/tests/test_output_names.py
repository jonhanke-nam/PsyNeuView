"""Run responses carry a friendly label per output vector (#632).

Each row of ``comp.results`` is the ``output_CIM`` port values in port order;
``outputNames`` names each one by its source node (prefixed with the containing
composition when nested). Covers the normal scheduler path, the autodiff path,
and the nested-composition case (EGO's EM retrievals).
"""

from pathlib import Path

import pytest

pytest.importorskip("psyneulink")

from app.services.executor import run_model

STROOP = str(Path(__file__).parent.parent / "test_model.py")
FEEDFORWARD = str(Path(__file__).parent.parent / "demos" / "autodiff_feedforward.py")
EGO = str(Path(__file__).parent.parent / "reference_models" / "Giallanza2024_ego_study2.py")


def test_labels_parallel_output_vectors_normal_path():
    r = run_model(
        STROOP,
        "stroop_model",
        {"colors_input": [[1.0, 0.0, 0.0]], "words_input": [[0.0, 0.0, 1.0]]},
        use_sandbox=False,
    )
    assert "error" not in r, r
    labels = r["outputNames"]
    # One label per output vector, named by the single OUTPUT node.
    assert labels == ["response"]
    assert len(labels) == len(r["results"][0]["output"])
    # #611 B1: and the port each comes from, parallel to the names.
    assert len(r["outputPortNames"]) == len(labels)
    assert all(isinstance(n, str) and n for n in r["outputPortNames"])


def test_labels_autodiff_single_output():
    pytest.importorskip("torch")
    r = run_model(
        FEEDFORWARD, "autodiff_comp", {"input_layer": [[1.0, 0.0], [0.0, 1.0]]}, use_sandbox=False
    )
    assert "error" not in r, r
    assert r["outputNames"] == ["output_layer"]


def test_labels_nested_composition_ego():
    """EGO has 3 output vectors: two EM-internal retrievals (prefixed by the
    nested composition name) and the top-level PREDICTION."""
    pytest.importorskip("torch")
    states = [
        [1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 1, 0, 0, 0, 0, 0, 0, 0, 0],
        [0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    ]
    r = run_model(EGO, "EGO_comp", {"state_input_layer": states}, use_sandbox=False)
    assert "error" not in r, r
    labels = r["outputNames"]
    assert labels == [
        "EM: PREVIOUS STATE [RETRIEVED]",
        "EM: CONTEXT [RETRIEVED]",
        "PREDICTION",
    ]
    assert len(labels) == len(r["results"][0]["output"])


STROOP_BASIC = str(Path(__file__).parent.parent / "reference_models" / "stroop_reference_basic.py")


def test_output_port_names_name_each_port_of_a_two_port_node():
    """#615: the DDM's two outputs come from one node; outputPortNames tells
    them apart, so the chart draws DECISION_VARIABLE and RESPONSE_TIME."""
    r = run_model(
        STROOP_BASIC,
        "stroop_model",
        {"color_input": [[1.0, 0.0]], "word_input": [[1.0, 0.0]], "task_input": [[1.0, 0.0]]},
        use_sandbox=False,
    )
    assert "error" not in r, r
    assert r["outputNames"] == ["decision", "decision"]
    assert r["outputPortNames"] == ["DECISION_VARIABLE", "RESPONSE_TIME"]
    assert len(r["outputPortNames"]) == len(r["results"][0]["output"])
