"""The warm worker lets go of a task's model once it has answered (#838).

A model stayed held, by PsyNeuLink's name registries and its own reference
cycles, until the next load replaced it, and the next load's snapshot of the
Compositions alive held it on purpose while the new one was built: two
models at once. A model the kept-build cache holds on purpose stays.
"""

import gc
import json

import pytest

pnl = pytest.importorskip("psyneulink")

from app.services import built_model_cache, sandbox_worker  # noqa: E402


def _alive(name):
    return [c for c in gc.get_objects() if issubclass(type(c), pnl.Composition) and c.name == name]


def _model(tmp_path, name):
    path = tmp_path / f"{name}.py"
    path.write_text(f"import psyneulink as pnl\n{name} = pnl.Composition(name='{name}', "
                    f"pathways=[pnl.ProcessingMechanism(name='{name}_a')])\n")
    return str(path)


def _task(task, **params):
    return json.loads(sandbox_worker._handle_one_task(json.dumps({"task": task, "params": params})))


@pytest.fixture(autouse=True)
def _clean_cache():
    built_model_cache.clear()
    sandbox_worker._let_go_of_model()
    yield
    built_model_cache.clear()


def test_a_tasks_model_is_let_go_after_its_answer(tmp_path):
    path = _model(tmp_path, "let_go_838")
    answer = _task("get_input_nodes", file_path=path, composition_name="let_go_838")
    assert "error" not in answer, answer
    assert sandbox_worker._let_go_of_model() > 0
    assert not _alive("let_go_838"), "the model is still held after the task answered"
    # Nothing left to do the second time: no collection after a task that built nothing.
    assert sandbox_worker._let_go_of_model() == 0


def test_a_model_the_cache_keeps_is_not_let_go(tmp_path):
    """Opening a model keeps its build for the first run (#476): not let go."""
    path = _model(tmp_path, "kept_838")
    answer = _task("introspect", file_path=path)
    assert answer.get("compositions"), answer
    assert built_model_cache._opened, "the open's build should be kept for the next run"
    sandbox_worker._let_go_of_model()
    gc.collect()
    assert _alive("kept_838")
    # ...and its names are still registered, so its next run sees what a fresh build would.
    from psyneulink.core.compositions.composition import CompositionRegistry

    assert any("kept_838" in entry.instanceDict for entry in CompositionRegistry.values())


def test_the_warm_worker_lets_go_once_idle_and_not_before(tmp_path):
    """The real worker loop: a task sent straight after the answer goes
    first (no wait added to it); once no task comes, the model is let go."""
    import os
    import subprocess
    import sys
    import time
    from pathlib import Path

    backend = Path(sandbox_worker.__file__).resolve().parents[2]
    log = tmp_path / "stderr.txt"
    path = _model(tmp_path, "loop_838")
    with open(log, "w") as err:
        proc = subprocess.Popen([sys.executable, "app/services/sandbox_worker.py", "--persistent"], cwd=backend,
                                env={**os.environ, "PYTHONPATH": str(backend)}, stdin=subprocess.PIPE,
                                stdout=subprocess.PIPE, stderr=err, text=True)
        try:
            assert proc.stdout.readline().startswith("###READY###")

            def ask():
                proc.stdin.write(json.dumps({"task": "get_input_nodes", "params": {
                    "file_path": path, "composition_name": "loop_838"}}) + "\n")
                proc.stdin.flush()
                while not proc.stdout.readline().rstrip().endswith(sandbox_worker.RESULT_MARKER):
                    pass
                return json.loads(proc.stdout.readline())

            assert "error" not in ask()
            assert "error" not in ask()  # at once: the first model isn't let go yet
            time.sleep(sandbox_worker.LET_GO_AFTER_IDLE + 2)
        finally:
            proc.stdin.close()
            proc.wait(timeout=30)
    said = log.read_text()
    assert said.count("let go of the last model") == 1, said[-2000:]
