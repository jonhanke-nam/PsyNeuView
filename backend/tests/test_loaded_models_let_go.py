"""A model loaded again and again in the model runner doesn't pile up (#773).

graph_scheduler remembers graphs, and with them every model loaded, and the
runner never collected what was left over. Each later load searches everything
in memory, so a picture that took 1 s took 9 s after forty of them, and the
runner grew past 2 GB.
"""

import gc
import os
import shutil
import subprocess
import sys
from pathlib import Path

import psyneulink as pnl
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import pnl_registry, sandbox_worker

DEMO = str(Path(__file__).resolve().parents[1] / "demos" / "stroop_with_control.py")


def alive() -> int:
    """Without collecting first: the runner doesn't either."""
    return sum(isinstance(o, pnl.Composition) for o in gc.get_objects())


IN_FRESH_PROCESS = "PSYNEUVIEW_TEST_FRESH_PROCESS"


@pytest.mark.parametrize("function_built", [False, True])
def test_earlier_models_are_let_go(tmp_path, function_built, request):
    # In a process of its own, as the runner is. How many are let pile up
    # depends on how many are in use, and the rest of the suite holds some.
    if not os.environ.get(IN_FRESH_PROCESS):
        test = f"{Path(__file__)}::{request.node.name}"
        done = subprocess.run(
            [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", test],
            cwd=Path(__file__).resolve().parents[1], env={**os.environ, IN_FRESH_PROCESS: "1"},
            capture_output=True, text=True, timeout=300,
        )
        assert done.returncode == 0 and "1 passed" in done.stdout, done.stdout[-3000:] + done.stderr[-1000:]
        return
    code = Path(DEMO).read_text()
    if function_built:  # no Composition of the module's own: found by searching memory (#859)
        code = "def build():\n" + "".join(f"    {line}\n" for line in code.splitlines()) + "    raise ValueError\nbuild()\n"
    model = tmp_path / "model.py"
    model.write_text(code)
    gc.collect()
    start, most = alive(), 0
    for _ in range(14):
        module = sandbox_worker.load_module(str(model), reset_registry=True, tolerate_exec_error=True)
        assert any(isinstance(v, pnl.Composition) for v in vars(module).values())
        most = max(most, alive() - start)
    assert most <= 9, "of 14 loaded"


@pytest.mark.skipif(shutil.which("dot") is None, reason="needs the Graphviz programs")
def test_a_picture_says_how_long_the_model_took_to_build(tmp_path):
    model = tmp_path / "slow.py"
    model.write_text("import time\ntime.sleep(1)\n" + Path(DEMO).read_text())
    answer = TestClient(app).post("/api/model/show-graph", json={
        "file_path": str(model), "composition_name": "Stroop_model", "options": {}}).json()
    assert 1 <= answer["buildSeconds"] <= answer["seconds"]


def test_a_graph_scheduler_without_the_cache_is_fine(monkeypatch):
    from graph_scheduler import utilities

    monkeypatch.delattr(utilities, "cached_hashable_graph_function")
    pnl_registry.forget_graphs()
