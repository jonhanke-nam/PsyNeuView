"""A person's model runs in the model runner, never in PsyNeuView's own
process (#817).

A model can end its own process or never finish. In the model runner that is
an error message; in the server it would close PsyNeuView, with any unsaved
work. The real routes are asked here, with models that do both, and with one
that writes down which process ran it.
"""

import ast
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import in_process, open_limits, sandbox

APP = Path(__file__).resolve().parents[1] / "app"
client = TestClient(app)

MODEL = '''import os
import psyneulink as pnl

{extra}
first = pnl.TransferMechanism(name="first")
second = pnl.TransferMechanism(name="second")
comp = pnl.Composition(name="comp", pathways=[[first, second]])
'''
NOTES_ITS_PROCESS = '''with open({file!r}, "a") as f:
    f.write(str(os.getpid()) + "\\n")
'''
ENDS_ITS_PROCESS = "os._exit(7)"
NEVER_FINISHES = "while True:\n    pass"


@pytest.fixture(autouse=True)
def _as_in_the_server(monkeypatch):
    """Without the tests' leave to build models in this process."""
    monkeypatch.delenv(in_process.ENV)
    yield
    monkeypatch.undo()
    sandbox.restart_warm_worker()


@pytest.fixture
def short_limit(monkeypatch):
    """The shortest time limit for building a model."""
    monkeypatch.setenv(open_limits.OPEN_ENV, str(open_limits.OPEN_BOUNDS[0]))
    return open_limits.OPEN_BOUNDS[0]


def _write(tmp_path, extra):
    path = tmp_path / "model.py"
    path.write_text(MODEL.format(extra=extra))
    return path


def _refused_and_unchanged(path, before):
    response = client.post("/api/model/convert", json={"file_path": str(path), "backup": True})
    assert response.status_code == 400, response.text
    assert path.read_text() == before
    assert [p.name for p in path.parent.iterdir() if p.name != "__pycache__"] == ["model.py"], "nothing left beside it"
    assert client.get("/health").status_code == 200
    return response.json()["detail"]


def test_converting_a_model_that_ends_its_own_process(tmp_path):
    path = _write(tmp_path, ENDS_ITS_PROCESS)
    detail = _refused_and_unchanged(path, path.read_text())
    assert "Python ended while converting the model (exit code" in detail, detail


def test_ending_without_an_error_code_says_so_too(tmp_path):
    path = _write(tmp_path, "os._exit(0)")
    assert "(exit code 0)" in _refused_and_unchanged(path, path.read_text())


def test_converting_a_model_that_never_finishes(tmp_path, short_limit, monkeypatch):
    path = _write(tmp_path, NEVER_FINISHES)
    detail = _refused_and_unchanged(path, path.read_text())
    assert f"stopped after {short_limit} seconds" in detail, detail
    # The next model still opens, with the usual time to build it: on a busy
    # CI runner a fresh runner's first build can take more than one second,
    # and this checks that the runner recovers, not how fast it builds.
    monkeypatch.delenv(open_limits.OPEN_ENV)
    path.write_text(MODEL.format(extra=""))
    assert client.post("/api/model/load", json={"file_path": str(path)}).status_code == 200


def _import_an_mdf_file():
    import psyneulink as pnl
    from modeci_mdf.mdf import Model

    model = Model(id="small")
    model.graphs.append(pnl.Composition(name="comp", nodes=[pnl.TransferMechanism(name="first")]).as_mdf_model())
    return client.post("/api/model/import-mdf",
                       files={"file": ("small.mdf.json", model.to_json().encode(), "application/json")})


@pytest.fixture
def models_folder(tmp_path, monkeypatch):
    folder = tmp_path / "models"
    monkeypatch.setattr("app.api.routes.get_default_save_dir", lambda: folder)
    return folder


def test_an_mdf_files_script_is_made_in_the_model_runner(models_folder, monkeypatch):
    from app.services import mdf_script

    def in_the_server(path):
        raise AssertionError("made in the server")

    monkeypatch.setattr(mdf_script, "script_from_mdf", in_the_server)
    response = _import_an_mdf_file()
    assert response.status_code == 200, response.text
    assert "TransferMechanism" in response.json()["source"]


@pytest.mark.parametrize("does, says", [
    ("os._exit(7)", "Python ended while importing the MDF file (exit code 7)"),
    ("while True: pass", "stopped after 1 seconds"),
])
def test_a_runner_that_ends_or_never_finishes_an_mdf_import(tmp_path, models_folder, monkeypatch, does, says):
    """With a stand-in for the runner, which does it at the first task.

    The stand-in plays only the warm runner, so the task is kept off the safe
    path, whose runners are started differently (``test_safe_path_scope``
    covers that an MDF import takes it). The real runner is back afterward,
    for the tests that follow in this process."""
    if "while" in does:
        monkeypatch.setenv(open_limits.OPEN_ENV, "1")
    stub = tmp_path / "stub_worker.py"
    stub.write_text(f'import os, sys\nprint("###READY###", flush=True)\nsys.stdin.readline()\n{does}\n')
    monkeypatch.setattr(sandbox.assistant_review, "worker_must_be_fresh", lambda model: False)
    monkeypatch.setattr(sandbox.os_sandbox, "active", lambda model=None: False)
    monkeypatch.setattr(sandbox, "WORKER_PATH", str(stub))
    sandbox.restart_warm_worker()
    try:
        response = _import_an_mdf_file()
        assert response.status_code == 400, response.text
        assert says in response.json()["detail"]
        assert not models_folder.exists(), "nothing was saved"
        assert client.get("/health").status_code == 200
    finally:
        monkeypatch.undo()
        sandbox.restart_warm_worker()


def test_every_route_that_runs_a_model_runs_it_outside_the_server(tmp_path):
    """Converting, opening, running and the rest, with a model that writes
    down the process it ran in."""
    file = tmp_path / "processes.txt"
    path = _write(tmp_path, NOTES_ITS_PROCESS.format(file=str(file)))
    at = {"file_path": str(path)}
    in_comp = {**at, "composition_name": "comp"}
    run = {**in_comp, "inputs": {"first": [[1.0]]}}
    for route, body in {
        "/api/model/load": at,
        "/api/model/input-nodes": in_comp,
        "/api/model/run": run,
        "/api/model/learn": {**run, "targets": {"second": [[1.0]]}, "epochs": 1},
        "/api/model/export-mdf": {**at, "fmt": "json"},
        "/api/model/convert": {**at, "backup": False},
    }.items():
        file.unlink(missing_ok=True)
        sandbox.restart_warm_worker()  # which may answer from the model it kept
        response = client.post(route, json=body)
        assert response.status_code != 404, route
        assert file.exists(), f"{route} didn't run the model: {response.text[:300]}"
        assert str(os.getpid()) not in file.read_text().split(), f"{route} ran the model in the server"


def test_the_in_process_way_is_refused_outside_the_tests(tmp_path):
    from app.services import executor, introspector

    path = str(_write(tmp_path, ""))
    for run_it in (
        lambda: introspector.load_and_introspect(path, use_sandbox=False),
        lambda: executor.run_model(path, "comp", {}, use_sandbox=False),
        lambda: executor.learn_model(path, "comp", {}, {}, 1, None, use_sandbox=False),
        lambda: executor.get_input_nodes(path, "comp", use_sandbox=False),
    ):
        with pytest.raises(RuntimeError, match="only in its model runner"):
            run_it()


#: Where a model may be run, or an MDF file read into one: files of the model
#: runner, and the in-process way that only the tests may use.
MAY_RUN = {
    "services/sandbox_worker.py", "services/mdf_script.py",
    "services/executor.py", "services/introspector.py",
}


def test_no_server_code_runs_a_model_itself():
    """A new call that runs a model, or reads an MDF file into one, in the server
    fails here: ask the model runner instead (``run_in_sandbox``)."""
    runs_code = {"exec", "exec_module", "load_module", "run_path", "run_module",
                 "generate_script_from_mdf", "generate_script_from_json", "script_from_mdf"}
    found, seen = [], set()
    for path in sorted(APP.rglob("*.py")):
        name = path.relative_to(APP).as_posix()
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            called = getattr(node.func, "attr", getattr(node.func, "id", None))
            if called in runs_code:
                seen.add(name)
                if name not in MAY_RUN:
                    found.append(f"{name}:{node.lineno} {called}")
            for k in node.keywords:
                if k.arg == "use_sandbox" and getattr(k.value, "value", None) is not True:
                    found.append(f"{name}:{node.lineno} use_sandbox")
    assert not found, found
    assert seen == MAY_RUN, "the check still sees the calls it knows of"
    for name in ("services/executor.py", "services/introspector.py"):
        source = (APP / name).read_text(encoding="utf-8")
        for function in ast.walk(ast.parse(source)):
            if isinstance(function, ast.FunctionDef) and "exec_module(" in (ast.get_source_segment(source, function) or ""):
                assert "in_process.require_tests()" in ast.get_source_segment(source, function), function.name
