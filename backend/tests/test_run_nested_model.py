"""Running a model with a nested Composition (#790).

PsyNeuLink 0.21 can't turn logging on for a Composition that holds a
projection, and PsyNeuView logs every node before a run, so no nested model
could be run.
"""

from pathlib import Path

import pytest

from app.services.executor import run_model

ROOT = Path(__file__).parents[2]
MINIMAL = ROOT / "frontend" / "e2e" / "fixtures" / "nested_minimal.py"
DEMO = ROOT / "backend" / "demos" / "nested_compositions.py"


@pytest.mark.parametrize("use_sandbox", [True, False])
def test_a_model_with_a_nested_composition_runs(tmp_path, use_sandbox):
    model = tmp_path / MINIMAL.name
    model.write_text(MINIMAL.read_text())
    result = run_model(str(model), "nested_minimal", {"outer_in": [[1, 0], [0, 1]]},
                       use_sandbox=use_sandbox)
    assert "error" not in result, result["error"]
    # A logistic of each input, passed through.
    outputs = [trial["output"][0] for trial in result["results"]]
    assert outputs == [pytest.approx([0.7310586, 0.5]), pytest.approx([0.5, 0.7310586])]
    # The nodes round the nested one are still logged.
    assert {"outer_in", "outer_out"} <= set(result["logs"])


def test_the_nested_demo_runs(tmp_path):
    model = tmp_path / DEMO.name
    model.write_text(DEMO.read_text())
    result = run_model(str(model), "outer_comp", {"outer_a": [[1.0, 0.0]]})
    assert "error" not in result, result["error"]
    assert len(result["results"]) == 1
