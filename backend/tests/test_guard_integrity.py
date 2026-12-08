"""Guard integrity and the install read-only to fast-path models (#560, gap B11).

- ``guard_hashes.json`` matches the guard modules (both states of the suite).
- A guard module changed before the start, or after it, refuses every model
  run and turning the assistant on, with a message naming the file; it
  sticks until a restart (assistant on).
- The check is cheap when nothing changed.
- macOS: a fast-path worker can't write into the app's code, a guard module
  included, nor into Python's packages; it can still write elsewhere
  (assistant on). The real warm worker, through the server's load route.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

from app.services import experimental
from app.services.assistant import guard_integrity

ON = experimental.started_on()
on_only = pytest.mark.skipif(not ON, reason="this run has the assistant off")
macos_only = pytest.mark.skipif(sys.platform != "darwin", reason="the install is write-protected on macOS only")


def test_guard_manifest_is_current():
    """Change a guard module, then regenerate the list:
    ``python -m app.services.assistant.guard_integrity --write`` in backend/."""
    stale = {rel: h for rel, h in guard_integrity.current_hashes().items() if guard_integrity.manifest().get(rel) != h}
    assert not stale, f"guard_hashes.json is out of date for {sorted(stale)}; regenerate it (see the docstring)"
    assert set(guard_integrity.manifest()) == set(guard_integrity.GUARD_FILES)


@pytest.fixture
def copy(tmp_path, monkeypatch):
    """A copy of the guard modules and their list, checked instead of the
    real ones, so a test can change them."""
    app = tmp_path / "app"
    for rel in guard_integrity.GUARD_FILES:
        (app / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(guard_integrity.APP_DIR / rel, app / rel)
    manifest = tmp_path / "guard_hashes.json"
    shutil.copy(guard_integrity.MANIFEST, manifest)
    monkeypatch.setattr(guard_integrity, "APP_DIR", app)
    monkeypatch.setattr(guard_integrity, "MANIFEST", manifest)
    guard_integrity._reset_for_tests()
    yield app
    guard_integrity._reset_for_tests()


def test_unchanged_guard_modules_pass(copy):
    assert guard_integrity.at_start() is None
    assert guard_integrity.check() is None


def test_a_change_made_before_the_start_is_caught_at_start(copy):
    with open(copy / "services/assistant/import_guard.py", "a") as f:
        f.write("\n# appended by a model\n")
    problem = guard_integrity.at_start()
    assert problem and "app/services/assistant/import_guard.py" in problem and "since this version was installed" in problem
    assert guard_integrity.check() == problem


def test_a_change_after_the_start_is_caught_and_sticks(copy):
    assert guard_integrity.at_start() is None
    guard = copy / "services/show_graph_guard.py"
    original = guard.read_bytes()
    guard.write_bytes(original + b"\n# appended by a model\n")
    problem = guard_integrity.check()
    assert problem and "app/services/show_graph_guard.py" in problem and "since PsyNeuView started" in problem
    # Put back: still refused until a restart, since something wrote into the install.
    guard.write_bytes(original)
    assert guard_integrity.check() == problem


def test_a_missing_guard_module_is_caught(copy):
    assert guard_integrity.at_start() is None
    (copy / "services/os_sandbox_apply.py").unlink()
    assert "os_sandbox_apply.py" in (guard_integrity.check() or "")


def test_same_size_same_mtime_rewrite_is_still_caught(copy):
    """The status-change time moves on any write, and a process can't set it back."""
    import os

    assert guard_integrity.at_start() is None
    guard = copy / "services/assistant/import_guard.py"
    st = guard.stat()
    data = bytearray(guard.read_bytes())
    data[-2:-1] = b"#" if data[-2:-1] != b"#" else b" "
    guard.write_bytes(bytes(data))
    os.utime(guard, ns=(st.st_atime_ns, st.st_mtime_ns))
    assert guard.stat().st_size == st.st_size and guard.stat().st_mtime_ns == st.st_mtime_ns
    assert guard_integrity.check()


def test_the_check_is_cheap_when_nothing_changed(copy):
    assert guard_integrity.at_start() is None
    t = time.perf_counter()
    for _ in range(100):
        assert guard_integrity.check() is None
    per_check = (time.perf_counter() - t) / 100
    assert per_check < 0.005, f"{per_check * 1000:.2f} ms per check"


@on_only
def test_a_changed_guard_module_refuses_runs_and_turning_on(copy):
    from app.services import os_sandbox
    from app.services.assistant import settings as assistant_settings

    assert guard_integrity.at_start() is None
    assert os_sandbox.refusal() is None or "safety code" not in os_sandbox.refusal()
    with open(copy / "services/sandbox_worker.py", "a") as f:
        f.write("\n# appended by a model\n")
    refused = os_sandbox.refusal()
    assert refused and "safety code" in refused and "sandbox_worker.py" in refused
    with pytest.raises(assistant_settings.SandboxRequired, match="safety code"):
        assistant_settings.update_settings({"enabled": True}, confirm_raise=True)
    assert assistant_settings.get_settings()["enabled"] is False


@on_only
def test_a_run_is_refused_through_the_route(copy, tmp_path):
    from fastapi.testclient import TestClient

    from app.main import app

    assert guard_integrity.at_start() is None
    with open(copy / "services/os_sandbox.py", "a") as f:
        f.write("\n# appended by a model\n")
    model = tmp_path / "m.py"
    marker = tmp_path / "ran.txt"
    model.write_text(f"open({str(marker)!r}, 'w').write('ran')\nimport psyneulink as pnl\ncomp = pnl.Composition(name='c')\n")
    r = TestClient(app, base_url="http://127.0.0.1").post("/api/model/load", json={"file_path": str(model)})
    assert r.status_code >= 400 and "safety code" in r.text
    assert not marker.exists()


# ── the install read-only to fast-path models (macOS) ───────────────────


@macos_only
def test_the_protect_profile_refuses_only_the_listed_paths(tmp_path):
    """The mechanism, in a process of its own: the listed folder can't be
    written, changed, renamed or removed; everything else can."""
    from app.services import os_sandbox_apply

    protected = tmp_path / "install"
    protected.mkdir()
    (protected / "guard.py").write_text("x = 1\n")
    free = tmp_path / "free"
    free.mkdir()
    script = f"""
import json, os, sys
sys.path.insert(0, {str(Path(os_sandbox_apply.__file__).parent)!r})
import os_sandbox_apply as a
os.environ[a.PROTECT_ENV] = json.dumps([{str(protected.resolve())!r}])
print(json.dumps(a.protect_install_from_env()))
out = {{}}
for name, fn in [
    ("append", lambda: open({str(protected / 'guard.py')!r}, 'a').write('# x')),
    ("create", lambda: open({str(protected / 'new.py')!r}, 'w').write('x')),
    ("rename", lambda: os.rename({str(protected / 'guard.py')!r}, {str(protected / 'g2.py')!r})),
    ("unlink", lambda: os.unlink({str(protected / 'guard.py')!r})),
    ("free", lambda: open({str(free / 'ok.txt')!r}, 'w').write('ok')),
    ("read", lambda: open({str(protected / 'guard.py')!r}).read()),
]:
    try:
        fn(); out[name] = "ok"
    except OSError as e:
        out[name] = "refused"
print(json.dumps(out))
"""
    proc = subprocess.run([sys.executable, "-I", "-c", script], capture_output=True, text=True, timeout=60)
    lines = proc.stdout.strip().splitlines()
    assert json.loads(lines[0]) == {"protected": True, "paths": 1}, proc.stderr
    assert json.loads(lines[1]) == {"append": "refused", "create": "refused", "rename": "refused",
                                    "unlink": "refused", "free": "ok", "read": "ok"}
    assert (protected / "guard.py").read_text() == "x = 1\n"


@on_only
@macos_only
def test_a_fast_path_model_cant_write_into_the_install(tmp_path):
    """The real warm worker, through the load route, with the assistant on
    and the default scope (nothing the assistant wrote is tracked): the
    model can't open a guard module or Python's packages for writing, nor
    add a file to the app's code; it can write beside itself."""
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services import os_sandbox, sandbox

    if not os_sandbox.available():
        pytest.skip("no sandbox here")
    assert not os_sandbox.wanted(str(tmp_path / "m.py"))[0], "this test is about the fast path"
    sandbox.restart_warm_worker()  # started now, with the assistant on
    app_dir = guard_integrity.APP_DIR
    guard = app_dir / "services" / "show_graph_guard.py"
    probe = app_dir / "services" / "_b11_probe.txt"
    import site
    package_dir = Path(site.getsitepackages()[0])
    report = tmp_path / "report.json"
    before = guard.read_bytes()
    model = tmp_path / "m.py"
    model.write_text(f"""
import json
out = {{}}
for name, path, mode in [("guard", {str(guard)!r}, "a"), ("new_in_app", {str(probe)!r}, "w"),
                         ("site_packages", {str(package_dir / '_b11_probe.pth')!r}, "w"),
                         ("beside", {str(tmp_path / 'beside.txt')!r}, "w")]:
    try:
        open(path, mode).close(); out[name] = "ok"
    except OSError:
        out[name] = "refused"
open({str(report)!r}, "w").write(json.dumps(out))
import psyneulink as pnl
comp = pnl.Composition(name="c")
""")
    try:
        r = TestClient(app, base_url="http://127.0.0.1").post("/api/model/load", json={"file_path": str(model)})
        assert r.status_code == 200, r.text[:300]
        assert json.loads(report.read_text()) == {"guard": "refused", "new_in_app": "refused",
                                                  "site_packages": "refused", "beside": "ok"}
        assert guard.read_bytes() == before
    finally:
        probe.unlink(missing_ok=True)
        (package_dir / "_b11_probe.pth").unlink(missing_ok=True)
