"""The model runner says what its PsyNeuLink can do, once, as it starts; the
server never imports PsyNeuLink or PyTorch to find out (#816)."""

import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import converter, runner_report, sandbox

client = TestClient(app)
BACKEND = Path(__file__).resolve().parents[1]
FACTS = {"version": "9.8.7", "torch": True, "llvm": False, "debugger_hook": True,
         "public_names": ["Composition", "TransferMechanism"]}


@pytest.fixture(autouse=True)
def _own_report(monkeypatch):
    """A report and a model runner of the test's own. A runner of this process
    that was started, or is starting, before the test keeps telling the real
    report, never this one; one started here tells only this one, and ends
    with the test. Before, a test's runner told a copy that was then thrown
    away, and the next star import waited two minutes (#840)."""
    monkeypatch.setattr(runner_report, "_state", runner_report._State())
    monkeypatch.setattr(sandbox, "_warm_worker", None)
    yield
    with sandbox._warm_worker_lock:
        ours = sandbox._warm_worker
    if ours is not None:
        with ours._lock:
            ours._kill(ours._proc)
            ours._proc = None


def _ask():
    info = client.get("/api/settings/info").json()
    return info["health"]["status"], info["features"], client.get("/api/execution-modes").json()


def test_before_the_runner_has_started_nothing_is_claimed():
    health, features, modes = _ask()
    assert health == "unknown"
    assert features == {"debugger_hook": None, "level": "unknown"}
    assert modes["known"] is False and modes["modes"] == []


def test_what_the_runner_said_is_what_the_page_is_told():
    runner_report.ready(FACTS)
    health, features, modes = _ask()
    assert health == "ok"
    assert features == {"debugger_hook": True, "level": "full"}
    assert {m["id"]: m["available"] for m in modes["modes"]} == {"PyTorch": True, "Python": True, "LLVM": False}
    assert client.get("/api/pnl-version").json() == {"version": "9.8.7"}


def _stub(tmp_path, monkeypatch, first_line):
    """A worker that says ``first_line`` (a file's text, read as it starts)."""
    said = tmp_path / "said.txt"
    said.write_text(first_line)
    stub = tmp_path / "stub_worker.py"
    stub.write_text(textwrap.dedent(f"""
        import sys
        print("a library's greeting", flush=True)
        print(open({str(said)!r}).read(), flush=True)
        for _ in sys.stdin:
            pass
    """))
    monkeypatch.setattr(sandbox, "WORKER_PATH", str(stub))
    return said


def test_a_restart_replaces_what_was_said_before(tmp_path, monkeypatch):
    """A restart is how another PsyNeuLink takes effect."""
    said = _stub(tmp_path, monkeypatch, sandbox.READY_MARKER + json.dumps(FACTS))
    worker = sandbox.WarmWorker(reports=True)
    try:
        assert runner_report.facts() == FACTS
        said.write_text(sandbox.FAILED_MARKER + json.dumps("ImportError: No module named 'numpy'"))
        worker.restart()
        health, features, modes = _ask()
        assert health == "import_failed" and features["debugger_hook"] is None and modes["modes"] == []
        assert "numpy" in client.get("/api/settings/info").json()["health"]["detail"]
        said.write_text(sandbox.READY_MARKER + json.dumps({**FACTS, "version": "10.0"}))
        worker.restart()
        assert client.get("/api/pnl-version").json() == {"version": "10.0"}
    finally:
        worker._kill(worker._proc)


def test_a_ready_line_that_comes_with_what_was_printed_before_it_is_read(tmp_path, monkeypatch):
    """A library's greeting and the ready line, in one write. readline() after
    a select took both into its own buffer, the select never fired again, and
    a runner that had started was given up on after two minutes (the rc4
    batch, #840). Which happened depended on how busy the machine was."""
    stub = tmp_path / "stub_worker.py"
    ready = sandbox.READY_MARKER + json.dumps(FACTS)
    stub.write_text(textwrap.dedent(f"""
        import sys
        sys.stdout.write("a library's greeting\\n" + {ready!r} + "\\n")
        sys.stdout.flush()
        for _ in sys.stdin:
            pass
    """))
    monkeypatch.setattr(sandbox, "WORKER_PATH", str(stub))
    monkeypatch.setattr(sandbox, "WORKER_READY_TIMEOUT", 20)
    worker = sandbox.WarmWorker(reports=True)
    try:
        assert worker.is_alive()
        assert runner_report.facts() == FACTS
    finally:
        worker._kill(worker._proc)


def test_what_an_earlier_start_says_after_a_switch_is_not_kept():
    """A restart forgets first and then waits for a start already under way;
    that start, of the PsyNeuLink being replaced, finishes after the forget.
    Its word is not kept, and nothing is claimed until the new one speaks."""
    before = runner_report.starting()
    runner_report.forget()  # a switch of PsyNeuLink
    assert runner_report.ready(FACTS, before) is False
    assert runner_report.current()["status"] == "unknown"
    after = runner_report.starting()
    assert runner_report.ready({**FACTS, "version": "10.0"}, after) is True
    assert runner_report.facts()["version"] == "10.0"


def test_of_two_starts_the_later_ones_word_is_kept():
    first, second = runner_report.starting(), runner_report.starting()
    runner_report.ready({**FACTS, "version": "10.0"}, second)
    assert runner_report.failed("ImportError: old", first) is False
    assert runner_report.facts()["version"] == "10.0"


def test_a_start_from_before_the_report_was_replaced_tells_its_own_report():
    """Each start tells the report it began with: one already starting when
    a test put in its own can't write into the test's (#840)."""
    real = runner_report._state
    ticket = runner_report.starting()
    runner_report._state = runner_report._State()
    try:
        runner_report.ready(FACTS, ticket)
        assert runner_report.current()["status"] == "unknown"
        assert real.report["facts"] == FACTS
    finally:
        runner_report._state = real


def test_a_star_import_starts_a_runner_that_was_stopped(tmp_path, monkeypatch):
    """A runner whose process ended says nothing again until it is started:
    the conversion waited its whole two minutes and gave up (#840)."""
    import time

    _stub(tmp_path, monkeypatch, sandbox.READY_MARKER + json.dumps(FACTS))
    worker = sandbox._get_warm_worker()
    worker._kill(worker._proc)
    runner_report.forget()
    source = "from psyneulink import *\na = TransferMechanism()\n"
    t0 = time.time()
    converted, was = converter.convert_star_imports(source)
    assert was and "pnl.TransferMechanism" in converted
    assert time.time() - t0 < 30
    assert worker.is_alive()


def test_a_runner_that_is_not_the_servers_says_nothing_about_psyneulink(tmp_path, monkeypatch):
    """Other tests start stand-in runners that fail on purpose. Each one told
    the report PsyNeuLink couldn't be loaded, and a later star import, in the
    same test process, was left unconverted (#821's CI)."""
    runner_report.ready(FACTS)
    _stub(tmp_path, monkeypatch, sandbox.FAILED_MARKER + json.dumps("ImportError: on purpose"))
    worker = sandbox.WarmWorker()
    try:
        worker.restart()
        assert runner_report.facts() == FACTS
    finally:
        worker._kill(worker._proc)


def test_a_pool_workers_end_says_nothing_about_psyneulink():
    runner_report.ready(FACTS)
    sandbox._PoolMember(None)._report_start("ended while starting", None)
    assert runner_report.facts() == FACTS


def test_a_star_import_is_left_alone_when_psyneulink_cant_be_loaded(monkeypatch):
    """Never converted by a guess at PsyNeuLink's names."""
    def a_runner_that_cant_load_it():
        runner_report.failed("ImportError: broken")

    monkeypatch.setattr(sandbox, "_get_warm_worker", a_runner_that_cant_load_it)
    source = "from psyneulink import *\na = TransferMechanism()\n"
    assert converter.convert_star_imports(source) == (source, False)


SESSION = '''
import json, sys, warnings
from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app
from app.services import sandbox

client = TestClient(app)
folder = Path(sys.argv[1])
loaded = lambda: sorted({"psyneulink", "torch"} & set(sys.modules))
out = {}

def ask(label):
    info = client.get("/api/settings/info").json()
    client.get("/api/execution-modes"), client.get("/api/pnl-version"), client.get("/api/settings/server-log")
    out[label] = {"health": info["health"]["status"], "hook": info["features"]["debugger_hook"], "loaded": loaded()}

ask("before")
sandbox._get_warm_worker()
ask("started")
import app.api.routes as routes
routes.get_default_save_dir = lambda: folder / "models"
(folder / "star.py").write_text("from psyneulink import *\\na = TransferMechanism(name='a')\\nc = Composition(name='c', nodes=[a])\\n")
at = {"file_path": str(folder / "star.py")}
star = client.post("/api/model/load", json=at)
out["star"] = {"status": star.status_code, "source": star.json().get("source")}
mdf = client.post("/api/model/export-mdf", json={**at, "fmt": "json"})
out["statuses"] = [
    client.post("/api/model/run", json={**at, "composition_name": "c", "inputs": {"a": [[1.0]]}}).status_code,
    mdf.status_code,
    client.post("/api/model/import-mdf", files={"file": ("m.mdf.json", mdf.content, "application/json")}).status_code,
    client.post("/api/model/convert", json={**at, "backup": False}).status_code,
    client.post("/api/model/export-project", json=at).status_code,
]
ask("used")
switch = Path(sys.argv[2])
switch.mkdir()
(switch / "__init__.py").write_text("raise ImportError('a part it needs is missing')\\n")
sandbox.restart_warm_worker()
ask("switched")
failed = client.post("/api/model/load", json=at)
out["opening"] = failed.text
print("RESULT" + json.dumps(out))
'''


def test_a_whole_session_leaves_psyneulink_out_of_the_server(tmp_path):
    """The real server's routes and the real runner, then a switch to a
    PsyNeuLink that doesn't import: the answers follow the switch. Before
    #816 the server said "installed and imports", while no model opened."""
    shadow = tmp_path / "installed"  # found before the real PsyNeuLink
    shadow.mkdir()
    env = {**os.environ, "PYTHONPATH": os.pathsep.join([str(shadow), str(BACKEND)]),
           "PSYNEUVIEW_ALLOWED_HOSTS": "testserver"}
    env.pop("PSYNEUVIEW_TESTS_RUN_MODELS_IN_PROCESS", None)
    done = subprocess.run([sys.executable, "-W", "ignore", "-c", SESSION, str(tmp_path), str(shadow / "psyneulink")],
                          capture_output=True, text=True, env=env, timeout=600, cwd=tmp_path)
    assert "RESULT" in done.stdout, done.stderr[-3000:]
    out = json.loads(done.stdout.split("RESULT")[-1])
    assert out["before"] == {"health": "unknown", "hook": None, "loaded": []}
    assert out["started"] == {"health": "ok", "hook": True, "loaded": []}
    assert out["star"]["status"] == 200 and "a = pnl.TransferMechanism" in out["star"]["source"]
    assert out["statuses"] == [200] * 5
    assert out["used"]["loaded"] == [], "something in the server imported it"
    assert out["switched"] == {"health": "import_failed", "hook": None, "loaded": []}
    assert "a part it needs is missing" in out["opening"]
