"""The kept-build cache in the sandbox worker (#468): when a kept build is
used, and when it must not be."""

import json

import pytest

from app.services import built_model_cache as cache
from tests.built_model_identity import clear, task

MODEL = """\
import json, os, sys
import psyneulink as pnl
HERE = os.path.dirname(os.path.abspath(__file__))
{extra}
a = pnl.TransferMechanism(name="A", function=pnl.Linear(slope={slope}),
                          integrator_mode=True, integration_rate=0.5)
comp = pnl.Composition(name="comp", pathways=[a])
"""


@pytest.fixture(autouse=True)
def _fresh_cache(monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_BUILT_MODEL_CACHE", "3")
    monkeypatch.setenv("PSYNEUVIEW_INTROSPECT_CACHE", "8")
    clear()
    yield
    clear()


def _model(tmp_path, slope=2.0, extra="", name="model.py"):
    path = tmp_path / name
    path.write_text(MODEL.format(slope=slope, extra=extra))
    return path


def _run(path, inputs=None):
    reply = task("run", {
        "file_path": str(path), "composition_name": "comp",
        "inputs": inputs or {"a": [[1.0], [1.0], [1.0]]}, "execution_mode": None,
    })
    assert not reply.get("error"), reply.get("error")
    return reply


def _outputs(reply):
    return [t["output"] for t in reply["results"]]


def test_second_run_reuses_the_build(tmp_path):
    path = _model(tmp_path)
    first, second = _run(path), _run(path)
    assert first["build"]["cache"] == "miss"
    assert second["build"]["cache"] == "hit"
    # The build is skipped, and says how long getting it took.
    assert second["build"]["seconds"] < first["build"]["seconds"]


def test_runs_are_independent(tmp_path):
    """The integrator starts from its built state every run, and nothing the
    previous run logged or computed is in the next run's reply."""
    path = _model(tmp_path)
    first = _run(path)
    second = _run(path)
    third = _run(path, {"a": [[1.0]]})
    assert _outputs(second) == _outputs(first)
    assert _outputs(third) == _outputs(first)[:1]
    assert third["numTrials"] == 1
    assert all(len(log["trials"]) == 1 for log in third["logs"].values())
    assert third["executionTrace"] == first["executionTrace"][: len(third["executionTrace"])]


def test_an_edit_is_a_miss_and_drops_the_old_build(tmp_path):
    path = _model(tmp_path, slope=2.0)
    before = _run(path)
    # A different length too: Python reuses its compiled copy of a file
    # changed within the same second at the same size.
    _model(tmp_path, slope=3.25)
    after = _run(path)
    assert after["build"]["cache"] == "miss"
    assert _outputs(after) != _outputs(before)
    assert len(cache.built_models) == 1


def test_a_change_to_an_imported_module_is_a_miss(tmp_path):
    (tmp_path / "pnv_helper_468.py").write_text("SLOPE = 2.0\n")
    extra = "sys.path.insert(0, HERE)\nimport pnv_helper_468"
    path = _model(tmp_path, slope="pnv_helper_468.SLOPE", extra=extra)
    try:
        before = _run(path)
        assert _run(path)["build"]["cache"] == "hit"
        (tmp_path / "pnv_helper_468.py").write_text("SLOPE = 5.25  # edited\n")
        after = _run(path)
        assert after["build"]["cache"] == "miss"
        # The stale module is not reused: the rebuild reads the new one.
        assert _outputs(after) != _outputs(before)
    finally:
        import sys
        sys.modules.pop("pnv_helper_468", None)


def test_a_change_to_a_file_the_model_reads_is_a_miss(tmp_path):
    (tmp_path / "slope.json").write_text(json.dumps(2.0))
    extra = "SLOPE = json.load(open(os.path.join(HERE, 'slope.json')))"
    path = _model(tmp_path, slope="SLOPE", extra=extra)
    _run(path)
    assert _run(path)["build"]["cache"] == "hit"
    (tmp_path / "slope.json").write_text(json.dumps(4.0))
    assert _run(path)["build"]["cache"] == "miss"


def test_a_different_psyneulink_is_a_miss(tmp_path, monkeypatch):
    path = _model(tmp_path)
    _run(path)
    monkeypatch.setattr(cache, "pnl_identity", lambda: "0.0.0@elsewhere")
    assert _run(path)["build"]["cache"] == "miss"


def test_a_different_execution_mode_is_a_different_build(tmp_path):
    path = _model(tmp_path)
    _run(path)
    reply = task("run", {"file_path": str(path), "composition_name": "comp",
                         "inputs": {"a": [[1.0]]}, "execution_mode": "Python"})
    assert reply["build"]["cache"] == "miss"


def test_off_and_bounded(tmp_path, monkeypatch):
    one, two = _model(tmp_path, name="one.py"), _model(tmp_path, name="two.py")
    monkeypatch.setenv("PSYNEUVIEW_BUILT_MODEL_CACHE", "1")
    _run(one)
    _run(two)
    assert len(cache.built_models) == 1
    assert _run(one)["build"]["cache"] == "miss"
    monkeypatch.setenv("PSYNEUVIEW_BUILT_MODEL_CACHE", "0")
    assert _run(one)["build"]["cache"] == "off"


def test_unseeded_numpy_while_building_is_never_kept(tmp_path):
    path = _model(tmp_path, slope="float(np.random.random())", extra="import numpy as np")
    assert _run(path)["build"]["cache"] == "not-reusable"
    reply = _run(path)
    assert reply["build"]["cache"] == "not-reusable"
    assert "numpy" in reply["build"]["reason"]


def test_seeded_numpy_is_kept_and_left_where_a_fresh_build_leaves_it(tmp_path):
    import numpy as np

    extra = "import numpy as np\nnp.random.seed(7)\nW = float(np.random.random())"
    path = _model(tmp_path, slope="W", extra=extra)
    _run(path)
    after_build = np.random.get_state()[1].copy()
    np.random.random(5)  # something else moves it in between
    assert _run(path)["build"]["cache"] == "hit"
    assert (np.random.get_state()[1] == after_build).all()


def test_a_python_random_import_unseeded_is_never_kept(tmp_path):
    path = _model(tmp_path, slope="random.random()", extra="import random")
    assert _run(path)["build"]["cache"] == "not-reusable"


def test_warnings_from_the_build_are_given_again(tmp_path):
    extra = "import warnings\nwarnings.warn('built with a warning (#468)')"
    path = _model(tmp_path, extra=extra)
    first, second = _run(path), _run(path)
    assert second["build"]["cache"] == "hit"
    said = lambda r: [w["message"] for w in r["captured_warnings"] if "#468" in w["message"]]
    assert said(first) == said(second) == ["built with a warning (#468)"]


def test_learn_and_run_keep_separate_builds(tmp_path):
    path = _model(tmp_path)
    _run(path)
    assert ("learn", str(path.resolve()), "None") not in cache.built_models._items
    assert len(cache.built_models) == 1


# ── Introspection answers ───────────────────────────────────────────────

def _introspect(path, **extra):
    return task("introspect", {"file_path": str(path), "developer_mode": False,
                               "flat": False, "pytorch": False, "show_graph": None, **extra})


def test_switching_back_reuses_the_introspection(tmp_path):
    path = _model(tmp_path)
    first = _introspect(path)
    hits = cache.introspections.stats.hits
    second = _introspect(path)
    assert cache.introspections.stats.hits == hits + 1
    assert first == second


def test_an_edit_is_introspected_again(tmp_path):
    path = _model(tmp_path, slope=2.0)
    _introspect(path)
    _model(tmp_path, slope=3.25)
    misses = cache.introspections.stats.misses
    _introspect(path)
    assert cache.introspections.stats.misses == misses + 1


def test_another_view_is_another_question(tmp_path):
    path = _model(tmp_path)
    _introspect(path)
    misses = cache.introspections.stats.misses
    _introspect(path, flat=True)
    assert cache.introspections.stats.misses == misses + 1


def test_developer_mode_is_never_kept(tmp_path):
    path = _model(tmp_path)
    _introspect(path, developer_mode=True)
    _introspect(path, developer_mode=True)
    assert len(cache.introspections) == 0


def test_the_warm_worker_starts_empty_after_a_restart(tmp_path):
    """The cache lives in the worker process: a restart (how a PsyNeuLink
    switch takes effect) empties it."""
    from app.services import sandbox
    from app.services.executor import run_model

    path = _model(tmp_path)
    run = lambda: run_model(str(path), "comp", {"a": [[1.0]]}, use_sandbox=True)
    run()
    assert run()["build"]["cache"] == "hit"
    sandbox.restart_warm_worker()
    assert run()["build"]["cache"] == "miss"


# ── Models that draw random numbers while building ──────────────────────

REF = __import__("pathlib").Path(__file__).parent.parent / "reference_models"


def _open_then_run_twice(filename, comp, inputs):
    task("introspect", {"file_path": str(REF / filename), "developer_mode": False,
                        "flat": False, "pytorch": False, "show_graph": None})
    run = {"file_path": str(REF / filename), "composition_name": comp, "inputs": inputs, "execution_mode": None}
    return task("run", run), task("run", run)


def test_opening_shows_the_build_draws_do_not_reach_its_state():
    """Stroop's build draws noise; opening it built it once already, from
    another place on the seed counter, and the two states match: so the
    second run can reuse the build (reseeded as a fresh build would be)."""
    first, second = _open_then_run_twice(
        "stroop_reference_basic.py", "stroop_model",
        {"color_input": [[1, 0]], "word_input": [[1, 0]], "task_input": [[1, 0]]},
    )
    # The open's build drew noise and nothing has yet shown whether that
    # reaches its state, so the first run builds afresh and compares (#476).
    assert first["build"]["cache"] == "rebuilt"
    assert second["build"]["cache"] == "hit"


def test_the_first_run_reuses_the_open(tmp_path):
    """#476: the open built the model; the first run uses that build."""
    path = _model(tmp_path)
    _introspect(path)
    first = _run(path)
    assert first["build"]["cache"] == "opened"
    assert _run(path)["build"]["cache"] == "hit"


def test_an_edit_after_the_open_is_a_miss(tmp_path):
    path = _model(tmp_path, slope=2.0)
    _introspect(path)
    _model(tmp_path, slope=3.25)
    assert _run(path)["build"]["cache"] == "miss"


def test_the_open_and_show_graph_settle_whether_draws_reach_the_state():
    """The page opens a model and asks show_graph about it: two builds from
    different seeds, so Stroop's first run can already reuse the open's."""
    f = str(REF / "stroop_reference_basic.py")
    task("introspect", {"file_path": f, "developer_mode": False, "flat": False, "pytorch": False, "show_graph": None})
    task("show_graph", {"file_path": f, "composition_name": "stroop_model", "options": {}})
    run = task("run", {"file_path": f, "composition_name": "stroop_model",
                       "inputs": {"color_input": [[1, 0]], "word_input": [[1, 0]], "task_input": [[1, 0]]},
                       "execution_mode": None})
    assert run["build"]["cache"] == "opened", run["build"]


def test_a_build_whose_draws_reach_its_state_is_never_kept():
    """Gilzenrat's build draws noise into the state its runs start from: a
    fresh build would start elsewhere, so every run builds afresh."""
    first, second = _open_then_run_twice("GilzenratModel.py", "task", {"INPUT LAYER": [[1, 0]]})
    assert first["build"]["cache"] == "not-reusable", first["build"]
    assert second["build"]["cache"] == "not-reusable"
    assert "reach its state" in second["build"]["reason"]


# ── Asking for a fresh build (#473) ─────────────────────────────────────

def test_a_fresh_run_neither_takes_nor_keeps_a_build(tmp_path):
    path = _model(tmp_path)
    _run(path)
    params = {"file_path": str(path), "composition_name": "comp",
              "inputs": {"a": [[1.0]]}, "execution_mode": None, "fresh": True}
    assert task("run", params)["build"]["cache"] == "fresh"
    assert _run(path)["build"]["cache"] == "hit"  # the kept one is untouched


def test_a_fresh_open_is_introspected_and_not_kept(tmp_path):
    path = _model(tmp_path)
    _introspect(path, fresh=True)
    assert len(cache.introspections) == 0
    assert _run(path)["build"]["cache"] == "miss"  # nor its build kept


def test_the_routes_take_fresh_as_a_field_or_a_header(tmp_path):
    from fastapi.testclient import TestClient

    from app.main import app

    path = _model(tmp_path)
    body = {"file_path": str(path), "composition_name": "comp", "inputs": {"a": [[1.0]]}}
    with TestClient(app) as client:
        assert client.post("/api/model/run", json=body).json()["build"]["cache"] in {"miss", "hit", "opened"}
        assert client.post("/api/model/run", json={**body, "fresh": True}).json()["build"]["cache"] == "fresh"
        headed = client.post("/api/model/run", json=body, headers={"X-PsyNeuView-Fresh": "1"})
        assert headed.json()["build"]["cache"] == "fresh"
        assert client.post("/api/model/run", json=body).json()["build"]["cache"] == "hit"

# ── The model's own folder (#494) ──────────────────────────────────────

LAZY = """\
import psyneulink as pnl
import pnv_folder_helper_468 as h


def scaled(variable):
    # Imported again while the model runs, as a function of a model may.
    import pnv_folder_helper_468
    return variable * pnv_folder_helper_468.SLOPE


a = pnl.ProcessingMechanism(name="A", function=pnl.UserDefinedFunction(custom_function=scaled))
comp = pnl.Composition(name="comp", pathways=[a])
"""


def _folder_model(folder, slope):
    folder.mkdir()
    (folder / "pnv_folder_helper_468.py").write_text(f"SLOPE = {slope}\n")
    (folder / "model.py").write_text(LAZY)
    return folder / "model.py"


def _value(path):
    return _run(path, {"a": [[1.0]]})["results"][0]["output"][0][0]


def test_a_kept_build_runs_with_its_own_folders_helpers(tmp_path):
    """Two models with a helper of the same name in different folders: a
    kept build of the first, run after the second, still finds its own."""
    a = _folder_model(tmp_path / "a", 2.0)
    b = _folder_model(tmp_path / "b", 7.0)
    assert _value(a) == 2.0
    assert _value(b) == 7.0
    again = _run(a, {"a": [[1.0]]})
    assert again["build"]["cache"] == "hit"
    assert again["results"][0]["output"][0][0] == 2.0
    assert _run(b, {"a": [[1.0]]})["results"][0]["output"][0][0] == 7.0


def test_editing_a_helper_in_the_models_folder_rebuilds(tmp_path):
    a = _folder_model(tmp_path / "a", 2.0)
    assert _value(a) == 2.0
    assert _run(a, {"a": [[1.0]]})["build"]["cache"] == "hit"
    (tmp_path / "a" / "pnv_folder_helper_468.py").write_text("SLOPE = 3.5  # edited\n")
    reply = _run(a, {"a": [[1.0]]})
    assert reply["build"]["cache"] == "miss"
    assert reply["results"][0]["output"][0][0] == 3.5
