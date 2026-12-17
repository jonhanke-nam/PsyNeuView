"""Step A of automatic reports sends nothing (#796): no address, no network
code, and nothing that tries when it runs."""

import ast
import re
import socket
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import recent_errors, worker_crashes
from app.services.auto_reports import choice, session_memory
from app.services.error_details import describe

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
OURS = [*sorted((BACKEND / "app/services/auto_reports").glob("*.py")), BACKEND / "app/api/auto_report_routes.py"]
URL = "/api/settings/automatic-reports"

#: Everything these files import, so that anything new is looked at here.
MAY_IMPORT = {
    "__future__", "ast", "base64", "builtins", "dataclasses", "datetime", "functools", "hashlib", "importlib.metadata",
    "logging", "os", "pathlib", "platform", "psutil", "re", "statistics", "subprocess", "threading", "typing", "uuid",
    "fastapi", "pydantic",
    "app.services", "app.services.app_config", "app.services.app_settings", "app.services.auto_reports",
    "app.services.auto_reports.published", "app.services.clone_manager", "app.services.running_from",
    "app.services.server_log", "app.services.settings_info", "app.services.startup_phases",
}


def test_the_code_has_no_address_and_no_network_code():
    assert len(OURS) >= 7
    for path in OURS:
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"https?://|wss?://|mailto:|\b\d{1,3}(\.\d{1,3}){3}\b", text), path.name
        for node in ast.walk(ast.parse(text)):
            if isinstance(node, ast.Import):
                assert {a.name for a in node.names} <= MAY_IMPORT, path.name
            elif isinstance(node, ast.ImportFrom):
                assert node.module in MAY_IMPORT, (path.name, node.module)


def test_the_page_asks_only_psyneuview():
    src = REPO / "frontend/src"
    ours = [p for p in src.rglob("*.ts*") if "automaticreports" in p.name.lower() and ".test." not in p.name]
    assert len(ours) >= 2
    for path in ours:
        text = path.read_text(encoding="utf-8")
        assert not re.search(r"https?://|wss?://|mailto:|sendBeacon|WebSocket|EventSource|XMLHttpRequest|import\(", text), path.name
        for call in re.findall(r"fetch\(([^,)]*)", text):
            assert call.strip().startswith(("BASE", "`${BASE}", '"/api/')), (path.name, call)


@pytest.fixture
def nothing_gets_out(monkeypatch):
    """Any connection, name lookup or program that could make one, noted and refused."""
    tried: list[str] = []

    def refuse(what):
        def f(*a, **k):
            tried.append(f"{what} {a[1:]}")
            raise AssertionError(f"tried to use the network: {what}")
        return f

    for name in ("connect", "connect_ex", "sendto"):
        monkeypatch.setattr(socket.socket, name, refuse(name))
    monkeypatch.setattr(socket, "getaddrinfo", refuse("getaddrinfo"))
    real = subprocess.Popen

    class Popen(real):
        def __init__(self, args, *a, **k):
            local = {"config", "ls-files", "diff", "merge-base", "rev-parse", "symbolic-ref"}
            if not (args[0] == "/usr/sbin/sysctl" or (args[0] == "git" and args[1] in local)):
                tried.append(str(args))
                raise AssertionError(f"started a program: {args}")
            super().__init__(args, *a, **k)

    monkeypatch.setattr(subprocess, "Popen", Popen)
    return tried


def test_nothing_goes_out_with_it_on_and_errors_to_tell(nothing_gets_out):
    """The whole of it, used: on, a crash, an error, memory, a new ID, a look, off."""
    client = TestClient(app)  # no lifespan: only these routes run
    try:
        assert client.post(URL, json={"on": True}).json()["on"] is True
        worker_crashes.record(-11, task="run", worker="Warm worker")
        try:
            raise ValueError("x")
        except ValueError as e:
            recent_errors.record(describe(e, None, "run"), "run")
        session_memory.note(model_opened=True)
        seen = client.get(f"{URL}/preview").json()
        assert seen["sent"] == []
        assert seen["would_send"]["crashes"]["list"] and seen["would_send"]["errors"]["list"]
        assert client.post(f"{URL}/new-id").status_code == 200
        assert client.post(URL, json={"on": False}).json()["on"] is False
        assert nothing_gets_out == []
    finally:
        worker_crashes.clear()
        recent_errors.clear()
        session_memory.clear()


def test_saying_yes_now_is_not_agreeing_to_send():
    import json

    from app.services.app_config import app_config_path

    choice.change(on=True)
    assert json.loads(app_config_path().read_text())["automatic_reports"]["agreed_to_send"] is False
