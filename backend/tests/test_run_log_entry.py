"""A run reports each node's log from the run's own context (#514)."""

import numpy as np

from app.services.sandbox_worker import run_log_entry

RUN = {"Trial": np.array([[0], [1]]), "value": np.array([[[1.0]], [[2.0]]])}
EMPTY = {"Trial": np.array([]), "value": np.array([None], dtype=object)}


def test_the_runs_own_context_even_when_another_comes_last():
    """Botvinick's RESPONSE: the run's entry, then an empty one from a context
    the run never executed in. The empty one used to be reported."""
    assert run_log_entry({"comp": RUN, "built": EMPTY}, "comp") is RUN


def test_without_the_runs_context_the_last_entry_with_trials():
    assert run_log_entry({"a": RUN, "b": EMPTY}, "missing") is RUN


def test_nothing_logged_in_this_run():
    assert run_log_entry({"b": EMPTY}, "comp") is None
    assert run_log_entry({}, "comp") is None


def test_a_run_reports_its_own_trials():
    from pathlib import Path

    from app.services.executor import run_model

    model = Path(__file__).parent.parent / "test_model.py"
    result = run_model(str(model), "stroop_model",
                       {"colors_input": [[1.0, 0.0, 0.0]] * 2, "words_input": [[0.0, 0.0, 1.0]] * 2})
    assert "error" not in result, result.get("error")
    for name, log in result["logs"].items():
        assert log["trials"] == [0, 1], name
        assert None not in log["values"], name
