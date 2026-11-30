"""A model edited within the same second still runs the new code (#481).

Python's own import reuses a cached ``__pycache__/*.pyc`` when the source
file's modification time (to the second) and size match what the cache
recorded. An edit that lands in the same second as the previous load and
keeps the file's length, such as changing one digit, was therefore executed
as the *old* code. These tests make that happen on purpose: they rewrite the
file with different content of the same length and put back the exact
modification time, so the timing never depends on the machine's speed.
"""

import json
import os
import sys

import pytest

pnl = pytest.importorskip("psyneulink")


@pytest.fixture(autouse=True)
def _write_bytecode(monkeypatch):
    # The bug needs Python to have written a .pyc on the first load; make
    # sure a PYTHONDONTWRITEBYTECODE in the environment doesn't hide it.
    monkeypatch.setattr(sys, "dont_write_bytecode", False)


def _rewrite_same_second(path, text):
    """Replace ``path``'s content with ``text`` (same length), keeping its
    modification time, as an edit in the same second would."""
    st = os.stat(path)
    with open(path, "w") as f:
        f.write(text)
    assert os.path.getsize(path) == st.st_size, "the test needs equal sizes"
    os.utime(path, ns=(st.st_atime_ns, st.st_mtime_ns))


_MODEL = (
    "import psyneulink as pnl\n"
    "mech = pnl.TransferMechanism(name='mech', function=pnl.Linear(slope={slope}))\n"
    "comp = pnl.Composition(name='comp')\n"
    "comp.add_node(mech)\n"
)


def _run(task_run, path):
    result = task_run({
        "file_path": str(path),
        "composition_name": "comp",
        "inputs": {"mech": [[1.0]]},
    })
    assert "error" not in result, result
    return result["results"][0]["output"][0][0]


def test_load_module_runs_the_edit_not_the_cached_bytecode(tmp_path):
    from app.services.sandbox_worker import load_module

    path = tmp_path / "model.py"
    path.write_text("VALUE = 'old'\n")
    assert load_module(str(path)).VALUE == "old"

    _rewrite_same_second(path, "VALUE = 'new'\n")
    assert load_module(str(path)).VALUE == "new"


def test_a_run_after_a_same_second_edit_uses_the_new_model(tmp_path):
    from app.services.sandbox_worker import task_run

    path = tmp_path / "model.py"
    path.write_text(_MODEL.format(slope=2))
    assert _run(task_run, path) == 2.0

    _rewrite_same_second(path, _MODEL.format(slope=3))
    assert _run(task_run, path) == 3.0


def test_user_model_writes_no_bytecode_next_to_the_model(tmp_path):
    from app.services.sandbox_worker import load_module

    path = tmp_path / "model.py"
    path.write_text("VALUE = 1\n")
    load_module(str(path))
    assert not (tmp_path / "__pycache__").exists()


_HELPER_MODEL = (
    "import os, sys\n"
    "sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))\n"
    "import stale_helper_475\n"
    "VALUE = stale_helper_475.VALUE\n"
)


def _worker_task(task, params):
    from app.services.sandbox_worker import _handle_one_task

    return json.loads(_handle_one_task(json.dumps({"task": task, "params": params})))


def test_an_edited_helper_module_is_imported_again(tmp_path):
    """A module of the user's own, next to the model, is held by the warm
    worker between tasks; an edit to it (same second, same size) must still
    reach the next load."""
    from app.services.sandbox_worker import load_module

    helper = tmp_path / "stale_helper_475.py"
    helper.write_text("VALUE = 'old'\n")
    path = tmp_path / "model.py"
    path.write_text(_HELPER_MODEL)
    try:
        assert load_module(str(path)).VALUE == "old"
        # What the warm worker does between tasks.
        _worker_task("no-such-task", {})
        _rewrite_same_second(helper, "VALUE = 'new'\n")
        _worker_task("no-such-task", {})
        assert load_module(str(path)).VALUE == "new"
        assert not (tmp_path / "__pycache__").exists()
    finally:
        sys.modules.pop("stale_helper_475", None)
        while str(tmp_path) in sys.path:
            sys.path.remove(str(tmp_path))


def test_an_unchanged_helper_module_is_kept(tmp_path):
    """Helpers are imported again only when one changed: an unchanged one
    stays loaded, so a warm worker doesn't pay for it every task."""
    from app.services.sandbox_worker import load_module

    helper = tmp_path / "stale_helper_475.py"
    helper.write_text("VALUE = 'old'\n")
    path = tmp_path / "model.py"
    path.write_text(_HELPER_MODEL)
    try:
        load_module(str(path))
        first = sys.modules["stale_helper_475"]
        _worker_task("no-such-task", {})
        load_module(str(path))
        assert sys.modules["stale_helper_475"] is first
    finally:
        sys.modules.pop("stale_helper_475", None)
        while str(tmp_path) in sys.path:
            sys.path.remove(str(tmp_path))


def test_in_process_run_uses_the_edit(tmp_path):
    """The in-process loaders (fallback and tests) follow the same rule."""
    from app.services.executor import run_model

    path = tmp_path / "model.py"
    path.write_text(_MODEL.format(slope=2))

    def run():
        result = run_model(str(path), "comp", {"mech": [[1.0]]}, use_sandbox=False)
        assert "error" not in result, result
        return result["results"][0]["output"][0][0]

    assert run() == 2.0
    _rewrite_same_second(path, _MODEL.format(slope=3))
    assert run() == 3.0


def test_sandboxed_run_uses_the_edit(tmp_path):
    """The same through the real sandbox worker, where the loader is imported
    as a sibling script module rather than from the app package."""
    from app.services.executor import run_model

    path = tmp_path / "model.py"
    path.write_text(_MODEL.format(slope=2))

    def run():
        result = run_model(str(path), "comp", {"mech": [[1.0]]})
        assert "error" not in result, result
        return result["results"][0]["output"][0][0]

    assert run() == 2.0
    _rewrite_same_second(path, _MODEL.format(slope=3))
    assert run() == 3.0


def test_only_the_users_own_modules_skip_pythons_cache(tmp_path):
    """Installed packages (PsyNeuLink among them) keep Python's compiled
    cache, so a worker's start isn't slowed by compiling them; anything else,
    such as a folder the user put on PYTHONPATH, is the user's own."""
    from app.services import fresh_source

    finder = fresh_source._UserModuleFinder(fresh_source._installed_roots())
    assert not finder._is_users(pnl.__file__)
    assert not finder._is_users(fresh_source.__file__)
    assert not finder._is_users(os.__file__)
    assert finder._is_users(str(tmp_path / "helper.py"))
