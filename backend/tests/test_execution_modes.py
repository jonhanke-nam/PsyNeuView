"""Tests for execution-backend capability detection (#537, Learn L4)."""

from fastapi.testclient import TestClient

from app.main import app
import pytest

from app.services import execution_modes, runner_report
from app.services.execution_modes import (
    DEFAULT_LEARN_MODE,
    composition_execution_modes,
    get_execution_modes,
)

client = TestClient(app)


def test_modes_cover_the_three_backends():
    ids = {m["id"] for m in get_execution_modes()}
    assert ids == {"PyTorch", "Python", "LLVM"}


def test_python_is_available_but_not_learnable():
    python = next(m for m in get_execution_modes() if m["id"] == "Python")
    assert python["available"] is True
    assert python["learnable"] is False
    assert python["reason"]  # always explains why it can't train


def test_default_learn_mode_is_a_learnable_mode_when_present():
    modes = {m["id"]: m for m in get_execution_modes()}
    default = modes[DEFAULT_LEARN_MODE]
    # PyTorch is the only learnable backend today; if torch is installed it
    # must be both available and learnable, otherwise nothing could train.
    if default["available"]:
        assert default["learnable"] is True


def test_unavailable_modes_carry_a_reason():
    for m in get_execution_modes():
        if not m["available"] or not m["learnable"]:
            assert m["reason"], f"{m['id']} should explain its limitation"


def test_endpoint_shape(monkeypatch):
    facts = execution_modes.probe()
    monkeypatch.setattr(runner_report, "_state", runner_report._State())
    runner_report.ready(facts)
    resp = client.get("/api/execution-modes")
    assert resp.status_code == 200
    body = resp.json()
    assert body["defaultLearn"] == DEFAULT_LEARN_MODE
    assert {m["id"] for m in body["modes"]} == {"PyTorch", "Python", "LLVM"}


def test_option_labels_use_psyneulinks_mode_names():
    """The Run and Learn selectors show these labels (#329): PsyNeuLink's own
    ExecutionMode names, with LLVM's "(compiled)" kept."""
    labels = {m["id"]: m["label"] for m in get_execution_modes()}
    assert labels == {"PyTorch": "PyTorch", "Python": "Python", "LLVM": "LLVM (compiled)"}


@pytest.mark.parametrize("torch_ok", [True, False])
@pytest.mark.parametrize("llvm_ok", [True, False])
def test_no_label_or_reason_says_graph(monkeypatch, torch_ok, llvm_ok):
    """#329: "graph" came out of the options and their tooltips, for every
    install and every kind of composition."""
    monkeypatch.setattr(execution_modes, "_torch_available", lambda: torch_ok)
    monkeypatch.setattr(execution_modes, "_llvm_available", lambda: llvm_ok)
    shown = [*get_execution_modes()]
    for is_autodiff in (True, False):
        for has_learning in (True, False):
            shown += composition_execution_modes(is_autodiff=is_autodiff, has_learning=has_learning)
    for m in shown:
        assert "graph" not in m["label"].lower(), m
        assert "graph" not in (m["reason"] or "").lower(), m
