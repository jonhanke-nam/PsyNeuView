"""A model loaded again and again in the model runner doesn't pile up (#773).

graph_scheduler remembers graphs, and with them every model loaded, and the
runner never collected what was left over. Each later load searches everything
in memory, so a picture that took 1 s took 9 s after forty of them, and the
runner grew past 2 GB.
"""

import gc
import shutil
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


@pytest.mark.parametrize("function_built", [False, True])
def test_earlier_models_are_let_go(tmp_path, function_built):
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
