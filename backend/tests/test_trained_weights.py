"""Learned weights are kept, continued from, saved and reopened (#672).

PsyNeuLink keeps a Composition's learned weights: a ``run()`` after a
``learn()`` uses them, and another ``learn()`` continues from them. Each Learn
and Run in PsyNeuView builds the model again, so the server keeps the weights
a Learn ended with and every later Run and Learn puts them back. These pin
that the weights put back give exactly what PsyNeuLink's own trained model
gives, that saved weights reopen to the same outputs, and that a projection
whose shape changed is skipped and named, never forced on.
"""

import importlib.util
import shutil
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.services import sandbox_worker as sw
from app.services import trained_weights as tw

DEMO = Path(__file__).parent.parent / "demos" / "xor_learning.py"
X = [[0, 0], [0, 1], [1, 0], [1, 1]]
Y = [[0], [1], [1], [0]]
RATE = 3.0


@pytest.fixture
def model(tmp_path):
    path = tmp_path / "xor_learning.py"
    shutil.copy(DEMO, path)
    tw.session_weights.clear()
    yield path
    tw.session_weights.clear()


def _native(path, epochs_each):
    """PsyNeuLink's own model, trained by successive learn() calls, then run."""
    import psyneulink as pnl

    pnl.clear_registry()
    spec = importlib.util.spec_from_file_location("native_xor", path)
    m = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = m
    spec.loader.exec_module(m)
    firsts = []
    for epochs in epochs_each:
        m.xor_comp.learn(inputs={"inputs": {m.input: X}, "targets": {m.output: Y}, "epochs": epochs},
                         learning_rate=RATE)
        firsts.append(np.ravel(m.xor_comp.results[-4 * epochs:][:4]))
    m.xor_comp.run(inputs={m.input: X})
    return np.ravel(m.xor_comp.results[-4:]), tw.extract(m.xor_comp)


def _learn(path, epochs, weights=None):
    r = sw.task_learn({
        "file_path": str(path), "composition_name": "xor_comp", "inputs": {"input": X},
        "targets": {"output": Y}, "epochs": epochs, "learning_rate": RATE,
        "fresh": True, "initial_weights": weights,
    })
    assert "error" not in r, r
    return r


def _run(path, weights=None):
    r = sw.task_run({"file_path": str(path), "composition_name": "xor_comp", "inputs": {"input": X},
                     "fresh": True, "initial_weights": weights})
    assert "error" not in r, r
    return np.array([np.ravel(t["output"])[0] for t in r["results"]]), r


def test_a_run_after_a_learn_uses_the_learned_weights(model):
    native_out, _ = _native(model, [20])
    learned = _learn(model, 20)
    assert learned["weightsApplied"] is None  # started from the code's weights
    out, reply = _run(model, learned["trainedWeights"])
    np.testing.assert_allclose(out, native_out, rtol=0, atol=1e-12)
    assert sorted(reply["weightsApplied"]["applied"]) == ["Input Weights", "Output Weights"]
    untrained, _ = _run(model)
    assert not np.allclose(untrained, out)


def test_a_second_learn_continues_from_the_first(model):
    native_out, _ = _native(model, [20, 5])
    first = _learn(model, 20)
    second = _learn(model, 5, first["trainedWeights"])
    # It starts where the first stopped, not from the code's weights again,
    # and ends exactly where PsyNeuLink's own two learn() calls do.
    assert second["epochLosses"][0] < first["epochLosses"][0]
    out, _ = _run(model, second["trainedWeights"])
    np.testing.assert_allclose(out, native_out, rtol=0, atol=1e-12)


def test_saved_weights_reopen_to_the_trained_models_outputs(model):
    native_out, _ = _native(model, [20])
    learned = _learn(model, 20)
    rec = tw.session_weights.record_learn(model, {**learned, "compositionName": "xor_comp"}, started_from=None)
    saved = tw.save(str(model), rec)
    assert Path(saved["files"][0]).name == "xor_learning.weights.yaml"
    meta = saved["metadata"]
    assert meta["epochs"] == 20 and meta["learningRate"] == RATE
    assert meta["sourceHash"] == tw.source_hash(model)
    assert meta["versions"]["psyneulink"] and meta["versions"]["psyneuview"]
    assert meta["finalLoss"] == learned["finalLoss"]

    # The app is closed and the model opened again.
    tw.session_weights.clear()
    assert tw.status(str(model))["offerSaved"] is True
    back = tw.read_saved(str(model))
    shapes = sw.task_weights_shapes({"file_path": str(model), "composition_name": "xor_comp"})["shapes"]
    matched = tw.match(back["weights"], shapes)
    assert matched["skipped"] == [] and matched["notSaved"] == []
    out, _ = _run(model, matched["weights"])
    np.testing.assert_allclose(out, native_out, rtol=0, atol=1e-12)


def test_a_projection_whose_shape_changed_is_skipped_and_named(model):
    learned = _learn(model, 5)
    weights = dict(learned["trainedWeights"])
    weights["Output Weights"] = [[0.5, 0.5]] * 10  # 10 x 2; the model's is 10 x 1
    weights["Gone Weights"] = [[1.0]]
    out, reply = _run(model, weights)
    report = reply["weightsApplied"]
    assert report["applied"] == ["Input Weights"]
    reasons = {s["projection"]: s["reason"] for s in report["skipped"]}
    assert reasons["Output Weights"] == "shape 10 x 2 saved, the model's is 10 x 1"
    assert "no learnable projection" in reasons["Gone Weights"]
    shapes = sw.task_weights_shapes({"file_path": str(model), "composition_name": "xor_comp"})["shapes"]
    matched = tw.match(weights, shapes)
    assert sorted(matched["weights"]) == ["Input Weights"]
    assert {s["projection"] for s in matched["skipped"]} == {"Output Weights", "Gone Weights"}


def test_large_matrices_go_to_an_npz_beside_the_yaml(model, monkeypatch):
    weights = {"Input Weights": np.arange(20.0).reshape(2, 10).tolist(), "Output Weights": [[0.25]] * 10}
    rec = {"weights": weights, "epochs": 3, "sourceHash": tw.source_hash(model)}
    monkeypatch.setattr(tw, "NPZ_THRESHOLD", 10)
    saved = tw.save(str(model), rec)
    assert saved["npz"] and Path(saved["files"][1]).name == "xor_learning.weights.npz"
    back = tw.read_saved(str(model))["weights"]
    assert back["Input Weights"] == weights["Input Weights"]
    # A later small save replaces it, leaving no .npz behind.
    monkeypatch.setattr(tw, "NPZ_THRESHOLD", 10_000)
    saved = tw.save(str(model), rec)
    assert not saved["npz"] and not Path(tw.npz_path(str(model))).exists()


def test_the_weights_sidecar_is_one_of_the_models_files(model):
    from app.services import sidecar_copy
    from app.services.sidecar_placement import model_sidecar_files

    tw.save(str(model), {"weights": {"Output Weights": [[0.1]] * 10}, "epochs": 1})
    assert tw.weights_path(str(model)) in model_sidecar_files(str(model))
    # Save a copy… carries it to the copy, renamed with the model.
    plan = sidecar_copy.plan(model, model.with_name("mine.py"))
    assert any(c.target.name == "mine.weights.yaml" for c in plan)


def test_the_tabs_status_and_reset(model):
    from app.main import app

    client = TestClient(app)
    assert client.get("/api/model/weights", params={"file_path": str(model)}).json()["inUse"] == "code"
    tw.session_weights.record_learn(model, {"trainedWeights": {"Output Weights": [[0.1]] * 10}, "epochs": 50},
                                    started_from=None)
    st = client.get("/api/model/weights", params={"file_path": str(model)}).json()
    assert st["inUse"] == "learned" and st["epochs"] == 50 and st["codeChanged"] is False
    # Edited code starts from its own weights, as re-running a script does,
    # and the tabs say what was set aside; keeping them is the user's choice.
    model.write_text(model.read_text() + "\n# an edit\n")
    st = client.get("/api/model/weights", params={"file_path": str(model)}).json()
    assert st["inUse"] == "code" and st["setAside"] == {"epochs": 50, "origin": "learned"}
    assert tw.session_weights.weights_for_run(model) is None
    st = client.post("/api/model/weights/keep", json={"file_path": str(model)}).json()
    assert st["inUse"] == "learned" and st["codeChanged"] is True
    assert tw.session_weights.weights_for_run(model) is not None
    csv_text = client.get("/api/model/weights/export", params={"file_path": str(model), "format": "csv"}).text
    assert csv_text.startswith("projection,Output Weights,shape,10,1")
    saved = client.post("/api/model/weights/save", json={"file_path": str(model)}).json()
    assert saved["saved"]["epochs"] == 50
    reset = client.post("/api/model/weights/reset", json={"file_path": str(model)}).json()
    assert reset["reset"] is True and reset["inUse"] == "code"
    # Answered this session: the saved weights aren't offered again.
    assert reset["offerSaved"] is False


def test_a_diverged_training_is_not_kept(model):
    rec = tw.session_weights.record_learn(
        model, {"trainedWeights": {"Output Weights": [[float("nan")]] * 10}, "epochs": 5}, started_from=None)
    assert rec is None and tw.session_weights.get(model) is None


def test_a_run_of_unsaved_edits_uses_the_models_weights(model, tmp_path, monkeypatch):
    from app.services import preview

    monkeypatch.setenv("PSYNEUVIEW_PREVIEW_ROOT", str(tmp_path / "previews"))
    weights = {"Output Weights": [[0.1]] * 10}
    tw.session_weights.record_learn(model, {"trainedWeights": weights, "epochs": 4}, started_from=None)
    # The same code, unsaved: the preview stands for the model.
    same = preview.write_preview(model, model.read_text())
    assert tw.session_weights.weights_for_run(same) == weights
    assert tw.status(str(same))["epochs"] == 4
    # Edited, unsaved: the edited code starts from its own weights.
    edited = preview.write_preview(model, model.read_text() + "\n# edited\n")
    assert tw.session_weights.weights_for_run(edited) is None


def test_putting_a_demo_back_forgets_its_weights(model):
    tw.session_weights.record_learn(model, {"trainedWeights": {"W": [[1.0]]}, "epochs": 1}, started_from=None)
    tw.session_weights.forget_under(model.parent)
    assert tw.session_weights.get(model) is None and not tw.session_weights.answered(model)
