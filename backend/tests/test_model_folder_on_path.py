"""A model can import helper files next to it, as with `python model.py` (#494).

Python puts the folder of the script it runs first on ``sys.path``, and so do
PyCharm and every other runner. PsyNeuView loads a model with ``importlib``,
which doesn't, so a model with ``from helpers import SLOPE`` failed to open in
PsyNeuView while it ran everywhere else.

These check every place model code runs (the warm sandbox worker, a one-off
worker, and the in-process introspector, executor and converter), and the two
things the warm worker makes hard: two models with same-named helpers in
different folders must not mix, and an edited helper must be read again.
"""

from __future__ import annotations

import os
import sys
import textwrap

import pytest

from app.services import experimental, model_folder, os_sandbox, sandbox
from app.services.executor import learn_model, run_model
from app.services.introspector import load_and_introspect
from app.services.sandbox import _run_cold
from tests.test_assistant_runner_guard import st  # noqa: F401  (a fixture)

HELPER = "pnv_sibling_helper_494"

MODEL = textwrap.dedent(f"""\
    import psyneulink as pnl
    from {HELPER} import SLOPE

    a = pnl.TransferMechanism(name='a', function=pnl.Linear(slope=SLOPE))
    comp = pnl.Composition(name='comp')
    comp.add_node(a)
""")

LEARN_MODEL = textwrap.dedent(f"""\
    import psyneulink as pnl
    from {HELPER} import HIDDEN

    input_layer = pnl.TransferMechanism(name="input_layer", input_shapes=2)
    hidden_layer = pnl.TransferMechanism(name="hidden_layer", input_shapes=HIDDEN)
    output_layer = pnl.TransferMechanism(name="output_layer", input_shapes=2)
    autodiff_comp = pnl.AutodiffComposition(name="autodiff_comp")
    autodiff_comp.add_node(input_layer)
    autodiff_comp.add_node(hidden_layer)
    autodiff_comp.add_node(output_layer)
    autodiff_comp.add_projection(sender=input_layer, receiver=hidden_layer)
    autodiff_comp.add_projection(sender=hidden_layer, receiver=output_layer)
""")


def _model(folder, slope, source=MODEL, name="model.py"):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{HELPER}.py").write_text(f"SLOPE = {slope}\nHIDDEN = 3\n")
    path = folder / name
    path.write_text(source)
    return str(path)


def _output(result):
    assert "error" not in result or not result["error"], result
    first = result["results"][0]
    return float((first["output"] if isinstance(first, dict) else first)[0][0])


@pytest.fixture(autouse=True)
def _no_leftover_helper():
    sys.modules.pop(HELPER, None)
    yield
    sys.modules.pop(HELPER, None)


# ── Every mode ──────────────────────────────────────────────────────────────


def test_opens_in_the_warm_worker(tmp_path):
    result = load_and_introspect(_model(tmp_path / "m", 2.0))
    assert not result.get("error"), result
    assert result["compositions"], result


def test_runs_in_the_warm_worker(tmp_path):
    path = _model(tmp_path / "m", 2.0)
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)


def test_learns_in_the_warm_worker(tmp_path):
    path = _model(tmp_path / "m", 2.0, source=LEARN_MODEL)
    result = learn_model(
        path, "autodiff_comp",
        {"input_layer": [[1.0, 0.0], [0.0, 1.0]]},
        {"output_layer": [[1.0, 0.0], [0.0, 1.0]]},
        epochs=2,
    )
    assert not result.get("error"), result


@pytest.mark.parametrize("task", ["introspect", "run"])
def test_runs_in_a_one_off_worker(tmp_path, task):
    """The cold fallback, and the job workers, start a fresh worker per task."""
    path = _model(tmp_path / "m", 2.5)
    params = {"file_path": path}
    if task == "run":
        params.update(composition_name="comp", inputs={"a": [[1.0]]})
    result = _run_cold(task, params, 120)
    assert not result.get("error"), result
    if task == "run":
        assert _output(result) == pytest.approx(2.5)


def test_opens_in_process(tmp_path):
    result = load_and_introspect(_model(tmp_path / "m", 2.0), use_sandbox=False)
    assert not result.get("error"), result
    assert result["compositions"], result


def test_runs_in_process(tmp_path):
    path = _model(tmp_path / "m", 3.0)
    out = run_model(path, "comp", {"a": [[1.0]]}, use_sandbox=False)
    assert _output(out) == pytest.approx(3.0)


def test_learns_in_process(tmp_path):
    path = _model(tmp_path / "m", 2.0, source=LEARN_MODEL)
    result = learn_model(
        path, "autodiff_comp",
        {"input_layer": [[1.0, 0.0], [0.0, 1.0]]},
        {"output_layer": [[1.0, 0.0], [0.0, 1.0]]},
        epochs=2, use_sandbox=False,
    )
    assert not result.get("error"), result


def test_converts_in_process(tmp_path):
    from app.services.converter import convert_to_standard_format

    path = _model(tmp_path / "m", 2.0)
    convert_to_standard_format(path, backup=False)


def test_in_process_leaves_the_path_as_it_was(tmp_path):
    before = list(sys.path)
    run_model(_model(tmp_path / "m", 3.0), "comp", {"a": [[1.0]]}, use_sandbox=False)
    assert sys.path == before
    assert HELPER not in sys.modules


# ── Two models, same-named helpers, one warm worker ─────────────────────────


def test_same_named_helpers_in_two_folders_do_not_mix_in_the_warm_worker(tmp_path):
    one = _model(tmp_path / "one", 2.0)
    two = _model(tmp_path / "two", 7.0)
    assert _output(run_model(one, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)
    assert _output(run_model(two, "comp", {"a": [[1.0]]})) == pytest.approx(7.0)
    assert _output(run_model(one, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)


def test_same_named_helpers_in_two_folders_do_not_mix_in_process(tmp_path):
    one = _model(tmp_path / "one", 2.0)
    two = _model(tmp_path / "two", 7.0)
    assert _output(run_model(one, "comp", {"a": [[1.0]]}, use_sandbox=False)) == pytest.approx(2.0)
    assert _output(run_model(two, "comp", {"a": [[1.0]]}, use_sandbox=False)) == pytest.approx(7.0)


def test_a_model_without_the_helper_does_not_find_the_last_ones(tmp_path):
    """The previous model's folder is off the path when the next one runs."""
    _model(tmp_path / "one", 2.0)
    run_model(str(tmp_path / "one" / "model.py"), "comp", {"a": [[1.0]]})
    lonely = tmp_path / "lonely"
    lonely.mkdir()
    (lonely / "model.py").write_text(MODEL)
    result = run_model(str(lonely / "model.py"), "comp", {"a": [[1.0]]})
    assert result.get("error") and HELPER in result["error"], result


# ── An edited helper is read again ──────────────────────────────────────────


def test_an_edited_helper_is_picked_up_in_the_warm_worker(tmp_path):
    path = _model(tmp_path / "m", 2.0)
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)
    (tmp_path / "m" / f"{HELPER}.py").write_text("SLOPE = 4.25\nHIDDEN = 3\n")
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(4.25)


def test_an_edited_helper_is_picked_up_in_process(tmp_path):
    path = _model(tmp_path / "m", 2.0)
    assert _output(run_model(path, "comp", {"a": [[1.0]]}, use_sandbox=False)) == pytest.approx(2.0)
    (tmp_path / "m" / f"{HELPER}.py").write_text("SLOPE = 4.25\nHIDDEN = 3\n")
    assert _output(run_model(path, "comp", {"a": [[1.0]]}, use_sandbox=False)) == pytest.approx(4.25)


def test_a_same_size_same_second_helper_edit_is_picked_up(tmp_path):
    """Needs the stale-code fix (#481 / #486): without it Python may reuse the
    helper's compiled copy, which it trusts while size and whole-second
    modification time match."""
    pytest.importorskip("app.services.fresh_source")
    path = _model(tmp_path / "m", 2.0)
    helper = tmp_path / "m" / f"{HELPER}.py"
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)
    before = helper.stat()
    helper.write_text("SLOPE = 5.0\nHIDDEN = 3\n")
    os.utime(helper, ns=(before.st_atime_ns, before.st_mtime_ns))
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(5.0)


# ── The path itself ─────────────────────────────────────────────────────────


def test_on_path_puts_the_folder_first_then_takes_it_and_its_modules_away(tmp_path):
    _model(tmp_path / "m", 1.0)
    folder = str(tmp_path / "m")
    before = list(sys.path)
    with model_folder.on_path(os.path.join(folder, "model.py")):
        assert sys.path[0] == folder
        __import__(HELPER)
        assert HELPER in sys.modules
        # What a model did by hand before this existed: also undone.
        sys.path.insert(0, folder)
    assert sys.path == before
    assert HELPER not in sys.modules


def test_on_path_keeps_what_was_there_before(tmp_path):
    _model(tmp_path / "m", 1.0)
    folder = str(tmp_path / "m")
    sys.path.append(folder)  # the user's own PYTHONPATH, say
    try:
        __import__(HELPER)
        with model_folder.on_path(os.path.join(folder, "model.py")):
            pass
        assert folder in sys.path
        assert HELPER in sys.modules, "imported before the turn, so not the turn's to drop"
    finally:
        sys.path.remove(folder)


def test_switch_to_ends_the_previous_models_turn(tmp_path):
    _model(tmp_path / "one", 1.0)
    _model(tmp_path / "two", 2.0)
    # Another test in this process may have left a worker-style turn open
    # (it called load_module directly); end it so it isn't counted here.
    model_folder.leave_current()
    before = list(sys.path)
    try:
        model_folder.switch_to(str(tmp_path / "one" / "model.py"))
        assert __import__(HELPER).SLOPE == 1.0
        model_folder.switch_to(str(tmp_path / "two" / "model.py"))
        assert str(tmp_path / "one") not in sys.path
        assert __import__(HELPER).SLOPE == 2.0
    finally:
        model_folder.leave_current()
    # Nothing that was there is gone, and neither folder is left behind.
    # (Compared as entries, not as one list: unrelated imports may append.)
    assert all(entry in sys.path for entry in before)
    assert str(tmp_path / "one") not in sys.path
    assert str(tmp_path / "two") not in sys.path
    assert HELPER not in sys.modules


def test_the_worker_keeps_an_unchanged_helper_for_the_same_folder(tmp_path):
    """Run, run again: the helper isn't imported again each task."""
    _model(tmp_path / "one", 1.0)
    _model(tmp_path / "two", 2.0)
    one = str(tmp_path / "one" / "model.py")
    try:
        model_folder.switch_to(one)
        first = __import__(HELPER)
        model_folder.leave_current()
        assert HELPER not in sys.modules
        model_folder.switch_to(str(tmp_path / "two" / "model.py"))
        assert __import__(HELPER).SLOPE == 2.0, "another folder never gets it"
        model_folder.switch_to(one)
        assert sys.modules.get(HELPER) is first
    finally:
        model_folder.leave_current()


def test_the_worker_imports_a_changed_helper_afresh_even_at_the_same_size_and_time(tmp_path):
    _model(tmp_path / "one", 1.0)
    helper = tmp_path / "one" / f"{HELPER}.py"
    one = str(tmp_path / "one" / "model.py")
    try:
        model_folder.switch_to(one)
        assert __import__(HELPER).SLOPE == 1.0
        model_folder.leave_current()
        st = helper.stat()
        helper.write_text("SLOPE = 9.0\nHIDDEN = 3\n")
        os.utime(helper, ns=(st.st_atime_ns, st.st_mtime_ns))
        model_folder.switch_to(one)
        assert HELPER not in sys.modules
    finally:
        model_folder.leave_current()


def test_the_worker_never_keeps_the_model_module_itself(tmp_path):
    path = _model(tmp_path / "one", 1.0)
    try:
        model_folder.switch_to(path)
        import importlib.util
        spec = importlib.util.spec_from_file_location("user_model", path)
        sys.modules["user_model"] = importlib.util.module_from_spec(spec)
        __import__(HELPER)
        model_folder.leave_current()
        kept = model_folder._kept.get(os.path.realpath(tmp_path / "one"), {})
        assert HELPER in kept and "user_model" not in kept
    finally:
        model_folder.leave_current()
        sys.modules.pop("user_model", None)


def test_installed_packages_under_a_models_folder_are_never_dropped():
    """A model in backend/ sits above backend/.venv. Packages imported from
    there during its turn must stay imported: dropping them made onnx's
    compiled module import twice, and MDF export failed with nanobind's "an
    object of the same name already exists" (#495's first CI run)."""
    folder_holding_the_venv = os.path.dirname(os.path.realpath(sys.prefix))
    model_folder.leave_current()
    try:
        model_folder.switch_to(os.path.join(folder_holding_the_venv, "model.py"))
        import modeci_mdf.interfaces.onnx  # noqa: F401  (onnx, nanobind)
        dropped = model_folder.leave_current()
        assert dropped == [], dropped[:5]
        import modeci_mdf.interfaces.onnx  # noqa: F401,F811  imports again cleanly
    finally:
        model_folder.leave_current()


def test_the_venv_itself_is_never_taken_off_the_path(tmp_path):
    site_packages = next(p for p in sys.path if p.endswith("site-packages"))
    model_folder.leave_current()
    try:
        model_folder.switch_to(os.path.join(site_packages, "model.py"))
    finally:
        model_folder.leave_current()
    assert site_packages in sys.path


# ── The safe path: a fresh worker per task, under the OS sandbox ──────────
#
# With the experimental assistant on, a run can take the safe path: a fresh
# single-use worker (the fork server's child, or a pool worker) under the
# operating-system sandbox. #495 came before that path was on devel, so these
# check a sibling helper imports there too, in both isolation modes (#494).

PID_MODEL = MODEL + "import os\nopen(os.path.join(os.path.dirname(__file__), 'pid.txt'), 'a').write(f'{os.getpid()}\\n')\n"


@pytest.mark.skipif(not experimental.started_on(), reason="the safe path exists only with the assistant on")
@pytest.mark.skipif(not os_sandbox.available(), reason="the safe path needs an OS sandbox")
@pytest.mark.parametrize("mode", ["fork", "pool"])
def test_a_sibling_helper_imports_on_the_safe_path(st, mode):  # noqa: F811  (st is a fixture)
    from tests.test_assistant_runner_guard import every_run_on_the_safe_path, load

    every_run_on_the_safe_path()
    st["monkeypatch"].setenv("PSYNEUVIEW_WORKER_ISOLATION", mode)
    st["monkeypatch"].setattr(os_sandbox, "_FORCED", "")
    folder = st["tmp"] / "Own"
    path = _model(folder, 2.0, source=PID_MODEL)

    r = load(path)
    assert r.status_code == 200, r.text
    assert r.json()["model"].get("compositions"), r.json()["model"]
    assert _output(run_model(path, "comp", {"a": [[1.0]]})) == pytest.approx(2.0)

    pids = {int(p) for p in (folder / "pid.txt").read_text().split()}
    assert len(pids) == 2, "the open and the run each get a fresh worker"
    assert sandbox._get_warm_worker()._proc.pid not in pids, "ran in the warm worker, not on the safe path"
