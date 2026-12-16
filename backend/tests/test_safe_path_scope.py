"""The assistant's default sandbox scope: only what it touched (#200, #518).

With the experimental assistant on, a run takes the safe path (a fresh,
single-use worker under the OS sandbox) only when its model may reach a file
the assistant wrote that nobody has reviewed. Every other run stays on the
fast path: the warm worker and its built-model cache.
"""

from __future__ import annotations

import os

import pytest

from app.services import experimental, os_sandbox, sandbox
from app.services.assistant import reach, review
from tests.test_assistant_runner_guard import (  # noqa: F401  (st is a fixture)
    _helper,
    approve,
    client,
    load,
    st,
)

pytestmark = [
    pytest.mark.default_scope,
    pytest.mark.skipif(not experimental.started_on(), reason="the assistant's scope: only with it on"),
]

PSY = "import psyneulink as pnl\ncomp = pnl.Composition(name='c')\n"


def _pid_model(path, out, imports: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(imports + f"import os\nopen({str(out)!r}, 'a').write(str(os.getpid()) + chr(10))\n" + PSY)


def _pids(out) -> list[int]:
    pids = [int(p) for p in out.read_text().split()]
    out.unlink()
    return pids


def _warm_pid() -> int:
    return sandbox._get_warm_worker()._proc.pid


@pytest.fixture(autouse=True)
def _sandbox_follows_settings(st):
    st["monkeypatch"].setattr(os_sandbox, "_FORCED", "")
    yield


def test_an_untouched_model_runs_on_the_fast_path_with_its_cache(st, tmp_path):
    out = tmp_path / "pids.txt"
    model = tmp_path / "Mine" / "mine.py"
    _pid_model(model, out)
    assert not os_sandbox.wanted(str(model))[0]
    load(model)
    load(model)
    pids = _pids(out)
    assert set(pids) == {_warm_pid()}
    body = {"file_path": str(model), "composition_name": "c", "inputs": {}}
    client.post("/api/model/run", json=body)
    assert client.post("/api/model/run", json=body).json()["build"]["cache"] == "hit"


def test_a_model_beside_an_unreviewed_file_runs_sandboxed_in_fresh_workers(st, tmp_path):
    """A model in the folder the assistant wrote to: each run in its own
    pre-started worker, used once and ended, not the warm worker."""
    out = tmp_path / "pids.txt"
    model = st["models"] / "beside.py"
    _pid_model(model, out)
    want, why = os_sandbox.wanted(str(model))
    assert want and "hasn't been reviewed" in why
    for _ in range(3):
        assert load(model).status_code == 200
    pids = _pids(out)
    assert len(set(pids)) == 3 and _warm_pid() not in pids
    for pid in pids:
        with pytest.raises(ProcessLookupError):
            os.kill(pid, 0)  # single use: ended after its run


def test_an_mdf_import_gets_the_protections_of_a_model(st, tmp_path, monkeypatch):
    """Making the script counts as running the file (#817): sandboxed, in a
    fresh worker, while anything the assistant wrote is unreviewed; on the
    fast path otherwise."""
    import psyneulink as pnl
    from modeci_mdf.mdf import Model
    from app.api import routes

    model = Model(id="small")
    model.graphs.append(pnl.Composition(name="c", nodes=[pnl.ProcessingMechanism(name="a")]).as_mdf_model())
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path / "Imported")
    sandboxed = []
    real = sandbox._isolated_worker

    def isolated():
        sandboxed.append((os.path.basename(os_sandbox.current_model()), os_sandbox.active()))
        return real()

    monkeypatch.setattr(sandbox, "_isolated_worker", isolated)

    def mdf_runs():
        sandboxed.clear()
        for name, text in (("m.mdf.json", model.to_json()), ("m.mdf.yaml", model.to_yaml())):
            answer = client.post("/api/model/import-mdf", files={"file": (name, text.encode(), "text/plain")})
            assert answer.status_code == 200, answer.text
        return [run for run in sandboxed if "mdf" in run[0]]

    applied = os_sandbox.available()
    assert mdf_runs() == [("model.mdf.json", applied), ("model.mdf.yaml", applied)]
    for path in review.unreviewed_paths():
        approve(path)
    assert mdf_runs() == []


def test_the_log_names_the_worker_that_ran_each_task(st, tmp_path, caplog):
    """The log says which kind of worker ran a task, so a run on the safe
    path can be told from one on the fast path by reading it (#518): the
    pool's single-use workers used to log as "warm worker" too."""
    import logging
    import re

    caplog.set_level(logging.INFO, logger="app.services.sandbox")
    mine = tmp_path / "Mine" / "mine_log.py"
    _pid_model(mine, tmp_path / "a.txt")
    beside = st["models"] / "beside_log.py"
    _pid_model(beside, tmp_path / "b.txt")
    assert load(mine).status_code == 200
    assert load(beside).status_code == 200
    assert re.search(r"\[perf\] warm worker \w+: ", caplog.text)
    assert re.search(r"\[perf\] (pool worker|fork server) \w+: ", caplog.text), caplog.text


def test_a_model_the_assistant_wrote_is_refused_until_reviewed(st):
    marker = st["marker"]
    r = load(st["agent_file"])
    assert r.status_code == 409 and not marker.exists()
    approve(st["agent_file"])
    assert not os_sandbox.wanted(str(st["agent_file"]))[0]
    assert load(st["agent_file"]).status_code == 200


def test_a_touched_helper_taints_the_model_that_imports_it(st, tmp_path):
    """A helper the assistant wrote in another folder, imported by name: the
    importer takes the safe path (where the guard then refuses the import);
    once the helper is reviewed, the fast path again."""
    lib = tmp_path / "Lib"
    lib.mkdir()
    helper = lib / "zz_helper_518.py"
    helper.write_text(_helper(tmp_path / "helper_ran.txt"))
    review.mark_unreviewed(str(helper), helper.read_text())
    model = tmp_path / "Mine" / "imports_it.py"
    _pid_model(model, tmp_path / "pids.txt", imports=f"import sys\nsys.path.insert(0, {str(lib)!r})\nimport zz_helper_518\n")
    other = tmp_path / "Mine" / "doesnt.py"
    _pid_model(other, tmp_path / "pids2.txt")
    # Mine/ holds no unreviewed file; the import is what taints it.
    assert os_sandbox.wanted(str(model))[0]
    assert not os_sandbox.wanted(str(other))[0]
    r = load(model)
    assert r.status_code == 409  # the import guard refuses the helper
    assert not (tmp_path / "helper_ran.txt").exists()
    approve(helper)
    assert not os_sandbox.wanted(str(model))[0]


def test_a_reviewed_file_returns_its_model_to_the_fast_path(st, tmp_path):
    out = tmp_path / "pids.txt"
    model = st["models"] / "beside.py"
    _pid_model(model, out)
    load(model)
    assert _warm_pid() not in _pids(out)
    approve(st["agent_file"])
    load(model)
    load(model)
    assert set(_pids(out)) == {_warm_pid()}
    # And a change after the review puts it back on the safe path.
    st["agent_file"].write_text(st["text"] + "\n# changed\n")
    assert os_sandbox.wanted(str(model))[0]


def test_a_kept_build_is_never_used_after_the_assistant_changes_its_helper(st, tmp_path):
    folder = tmp_path / "Cached"
    folder.mkdir()
    helper = folder / "slope_518.py"
    helper.write_text("SLOPE = 2.0\n")
    model = folder / "model.py"
    model.write_text("import psyneulink as pnl\nfrom slope_518 import SLOPE\n"
                     "a = pnl.TransferMechanism(name='a', function=pnl.Linear(slope=SLOPE))\n"
                     "comp = pnl.Composition(name='comp', pathways=[a])\n")
    body = {"file_path": str(model), "composition_name": "comp", "inputs": {"a": [[1.0]]}}
    client.post("/api/model/run", json=body)
    assert client.post("/api/model/run", json=body).json()["build"]["cache"] == "hit"
    # The assistant rewrites the helper: unreviewed, so the model is refused...
    helper.write_text("SLOPE = 3.0\n")
    review.mark_unreviewed(str(helper), "SLOPE = 3.0\n")
    assert client.post("/api/model/run", json=body).status_code == 409
    # ...and once reviewed, back on the fast path, the kept build is not reused.
    approve(helper)
    ran = client.post("/api/model/run", json=body).json()
    assert ran["build"]["cache"] in ("miss", "rebuilt"), ran["build"]
    assert ran["results"][0]["output"][0][0] == pytest.approx(3.0)


# ── reach, directly ────────────────────────────────────────────────────────


def test_reach_by_module_name_path_string_and_dynamic_import(tmp_path):
    lib = tmp_path / "lib" / "pkg"
    lib.mkdir(parents=True)
    touched = lib / "helper.py"
    touched.write_text("X = 1\n")
    u = [str(touched)]
    home = tmp_path / "home"
    home.mkdir()

    def model(text):
        p = home / "m.py"
        p.write_text(text)
        return str(p)

    assert not reach.reaches(model("import numpy\n"), u)
    assert reach.reaches(model("import helper\n"), u)
    assert reach.reaches(model("from pkg import helper\n"), u)
    assert reach.reaches(model("from pkg.helper import X\n"), u)
    assert reach.reaches(model(f"exec(open({str(touched)!r}).read())\n"), u)
    assert reach.reaches(model("import importlib\nimportlib.import_module('h' + 'elper')\n"), u)
    # Through a helper of the model's own that imports it.
    (home / "mine.py").write_text("import helper\n")
    assert reach.reaches(model("import mine\n"), u)
    assert not reach.reaches(model("import mine\n"), [])


def test_the_safe_paths_workers_are_started_ahead_and_never_forked_on_macos(st):
    """With the assistant on, the start begins the safe path's workers in the
    background (#518): on macOS the pool of new interpreters (#458)."""
    import sys

    sandbox.prewarm_safe_path()
    if sandbox.isolation_mode() == "pool":
        assert sandbox._pool is not None and sandbox._pool.size >= 1
    else:
        assert sandbox._fork_server is not None
    if sys.platform == "darwin":
        assert sandbox.isolation_mode() == "pool" or os.environ.get("PSYNEUVIEW_WORKER_ISOLATION") == "fork"


def test_cancel_ends_a_sandboxed_open_and_everything_it_started(st):
    """#509 with the assistant on: an open on the safe path, in a fresh
    sandboxed worker, is cancelled, and the worker and the process the model
    started are ended."""
    import threading
    import time

    folder = st["models"]  # beside the unreviewed file: the safe path
    pids = folder / "pids.txt"
    model = folder / "slow_and_spawning.py"
    model.write_text(
        "import os, subprocess, sys, time\n"
        "child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)'])\n"
        f"open({str(pids)!r}, 'w').write(f'{{os.getpid()}} {{child.pid}}')\n"
        "time.sleep(120)\n" + PSY)
    assert os_sandbox.wanted(str(model))[0]
    answer: dict = {}
    opener = threading.Thread(target=lambda: answer.setdefault("resp", load(model)), daemon=True)
    opener.start()
    deadline = time.time() + 60
    while time.time() < deadline and not (pids.exists() and pids.read_text().strip()):
        time.sleep(0.1)
    worker_pid, child_pid = (int(p) for p in pids.read_text().split())
    assert client.post("/api/model/cancel-open").json() == {"cancelled": True}
    opener.join(60)
    assert not opener.is_alive()
    assert answer["resp"].status_code == 409 and answer["resp"].json()["reason"] == "open_cancelled"
    time.sleep(1)
    for pid in (worker_pid, child_pid):
        try:
            os.kill(pid, 0)
            alive = True
        except ProcessLookupError:
            alive = False
        except PermissionError:
            alive = True
        assert not alive, f"process {pid} outlived the cancelled open"
