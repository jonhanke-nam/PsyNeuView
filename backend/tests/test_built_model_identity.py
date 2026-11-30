"""A kept build gives exactly what a fresh build gives (#468).

The warm worker keeps the model it built for a run and reuses it for the
next run of the same content, from a fresh copy of its just-built state. This
is the proof that doing so changes nothing: for every reference model, two
runs from a kept build and two from fresh builds, compared bit for bit, and
the same for Learn.

PsyNeuLink seeds each of a model's random components from a global counter
as it is built, so two fresh builds agree only when the counter starts in the
same place: each run below sets it first, as the reference equivalence matrix
does. A run whose counter has moved on since the kept build (as it always has
in the app) must match a fresh build made at that counter: the kept build
reseeds itself the way the fresh build would have, or, if the numbers it drew
while building could have reached its state, is checked against a fresh build
once (``rebuilt``) or not kept at all (``not-reusable``).
"""

import pytest
from psyneulink.core.globals.utilities import set_global_seed

from tests.built_model_identity import clear, comparable, first_difference, task
from tests.test_reference_equivalence_matrix import REF_DIR, REFERENCE_MODELS

ROOT = REF_DIR.parent

# Models whose build draws random numbers into the state its runs start
# from: a run after the seed counter has moved can't reuse the kept build.
DRIFT_SENSITIVE = {"gilzenrat"}


def _run_params(model):
    return {
        "file_path": str(REF_DIR / model.filename),
        "composition_name": model.composition,
        "inputs": model.inputs,
        "execution_mode": None,
    }


def _same(a, b, what, *, first_run_only=True):
    ca, cb = comparable(a, first_run_only=first_run_only), comparable(b, first_run_only=first_run_only)
    assert ca == cb, f"{what}: {first_difference(ca, cb)}"


def _seeded(seed, name, params, monkeypatch, *, cache):
    set_global_seed(seed)
    reply = task(name, params, cache=cache, monkeypatch=monkeypatch)
    assert not reply.get("error"), reply.get("error")
    return reply


@pytest.mark.parametrize("model", REFERENCE_MODELS, ids=lambda m: m.key)
def test_run_from_a_kept_build_matches_a_fresh_build(model, monkeypatch):
    params = _run_params(model)
    clear()
    fresh = {s: _seeded(s, "run", params, monkeypatch, cache=False) for s in (11, 22, 33)}
    again = _seeded(11, "run", params, monkeypatch, cache=False)
    _same(fresh[11], again, "two fresh builds")

    clear()
    first = _seeded(11, "run", params, monkeypatch, cache=True)
    assert first["build"]["cache"] == "miss", first["build"]
    _same(first, fresh[11], "a kept build's first run")

    second = _seeded(11, "run", params, monkeypatch, cache=True)
    assert second["build"]["cache"] == "hit", second["build"]
    _same(second, fresh[11], "a kept build's second run", first_run_only=False)

    # The counter moved on, as it always has in the app.
    moved = _seeded(22, "run", params, monkeypatch, cache=True)
    _same(moved, fresh[22], "a run after the seed counter moved", first_run_only=False)
    later = _seeded(33, "run", params, monkeypatch, cache=True)
    _same(later, fresh[33], "a later run", first_run_only=False)
    if model.key in DRIFT_SENSITIVE:
        assert later["build"]["cache"] == "not-reusable", later["build"]
    else:
        assert later["build"]["cache"] == "hit", later["build"]


# Learn: a pathway model (Montague's TD), a supervised pathway demo, and an
# AutodiffComposition. Each Learn starts from the untrained weights.
def _montague_learn():
    import importlib.util
    import sys

    import psyneulink as pnl

    path = REF_DIR / "MontagueDayanSejnowski96.py"
    pnl.clear_registry()
    spec = importlib.util.spec_from_file_location("identity_montague", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    stimuli = module.build_stimulus_dictionary(
        module.sample_mechanism, module.target_mechanism, no_reward_trials={3}
    )
    to_list = lambda vs: [list(map(float, v)) for v in vs[:6]]
    return {
        "file_path": str(path), "composition_name": "comp",
        "inputs": {"sample_mechanism": to_list(stimuli[module.sample_mechanism])},
        "targets": {"action_selection": to_list(stimuli[module.target_mechanism])},
        "epochs": 3,
    }


_ZERO, _RED, _GREEN = [0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]
LEARNS = {
    "montague": _montague_learn,
    "stroop_learn_demo": lambda: {
        "file_path": str(ROOT / "demos" / "simple_stroop_learn.py"),
        "composition_name": "stroop_learn_model",
        "inputs": {"colors_input": [_ZERO, _ZERO, _RED, _GREEN], "words_input": [_RED, _GREEN, _ZERO, _ZERO]},
        "targets": {"response": [[1.0, 0.0], [0.0, 1.0], [1.0, 0.0], [0.0, 1.0]]},
        "epochs": 5,
    },
    "autodiff_demo": lambda: {
        "file_path": str(ROOT / "demos" / "autodiff_feedforward.py"),
        "composition_name": "autodiff_comp",
        "inputs": {"input_layer": [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]]},
        "targets": {"output_layer": [[1.0, 0.0], [0.0, 1.0], [1.0, 1.0]]},
        "epochs": 10, "learning_rate": 0.05,
    },
}


@pytest.mark.parametrize("name", sorted(LEARNS))
def test_learn_from_a_kept_build_matches_a_fresh_build(name, monkeypatch):
    params = LEARNS[name]()
    clear()
    fresh = {s: _seeded(s, "learn", params, monkeypatch, cache=False) for s in (11, 22)}

    clear()
    first = _seeded(11, "learn", params, monkeypatch, cache=True)
    assert first["build"]["cache"] == "miss", first["build"]
    _same(first, fresh[11], "a kept build's first Learn")
    second = _seeded(11, "learn", params, monkeypatch, cache=True)
    assert second["build"]["cache"] == "hit", second["build"]
    _same(second, fresh[11], "a second Learn, which must start untrained", first_run_only=False)
    moved = _seeded(22, "learn", params, monkeypatch, cache=True)
    _same(moved, fresh[22], "a Learn after the seed counter moved", first_run_only=False)


# The first run after an open reuses the open's build (#476). The page opens
# a model (introspection) and asks show_graph about it, both building it,
# then the user runs it; the run must match a fresh build's.
OPENED_EXPECTED = {"gilzenrat": "not-reusable"}


@pytest.mark.parametrize("model", REFERENCE_MODELS, ids=lambda m: m.key)
def test_first_run_after_an_open_matches_a_fresh_build(model, monkeypatch):
    params = _run_params(model)
    clear()
    fresh = _seeded(11, "run", params, monkeypatch, cache=False)

    clear()
    set_global_seed(5)
    task("introspect", {"file_path": params["file_path"], "developer_mode": False, "flat": False,
                        "pytorch": False, "show_graph": None}, cache=True, monkeypatch=monkeypatch)
    set_global_seed(7)
    task("show_graph", {"file_path": params["file_path"], "composition_name": model.composition,
                        "options": {}}, cache=True, monkeypatch=monkeypatch)
    first = _seeded(11, "run", params, monkeypatch, cache=True)
    assert first["build"]["cache"] == OPENED_EXPECTED.get(model.key, "opened"), first["build"]
    _same(first, fresh, "the first run after an open")
    second = _seeded(11, "run", params, monkeypatch, cache=True)
    _same(second, fresh, "the second run after an open", first_run_only=False)
