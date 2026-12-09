"""The crash guard fails a test run during which Python crashed, naming the test (#684).

A stand-in reports folder (``PNV_CRASH_REPORTS_DIR``) takes the place of
``~/Library/Logs/DiagnosticReports``: a test that "crashes" writes a report
there in macOS's format, and nothing crashes for real.
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

from tests import crash_guard

GUARD = Path(crash_guard.__file__).resolve()


def _ips(when: float, pid: int = 66453) -> str:
    """A crash report in the shape macOS writes (a header line, then JSON)."""
    capture = datetime.fromtimestamp(when, UTC).strftime("%Y-%m-%d %H:%M:%S.%f")[:-2] + " +0000"
    header = {"app_name": "Python", "bug_type": "309", "name": "Python"}
    body = {
        "captureTime": capture, "pid": pid,
        "procPath": "/Library/Frameworks/Python.framework/Versions/3.13/Resources/Python.app/Contents/MacOS/Python",
        "exception": {"type": "EXC_BAD_ACCESS", "signal": "SIGSEGV"},
        "faultingThread": 1,
        "usedImages": [{"name": "Python"}],
        "threads": [{"frames": []}, {"frames": [{"imageIndex": 0, "symbol": "dump_frame"},
                                                {"imageIndex": 0, "symbol": "dump_traceback"}]}],
    }
    return json.dumps(header) + "\n" + json.dumps(body, indent=2)


CONFTEST = "from tests import crash_guard\n\ndef pytest_configure(config):\n    crash_guard.register(config)\n"

INNER = """
import os, time
from pathlib import Path
from tests.test_crash_guard_684 import _ips

def test_fine():
    pass

def test_that_crashes():
    Path(os.environ["PNV_CRASH_REPORTS_DIR"], "Python-2026-12-09-094314.ips").write_text(_ips(time.time()))

def test_after():
    pass
"""


def test_a_new_crash_report_fails_the_run_and_names_the_test(pytester, monkeypatch, tmp_path):
    reports = tmp_path / "DiagnosticReports"
    reports.mkdir()
    (reports / "Python-2026-01-01-000000.ips").write_text("an earlier crash: not this run's")
    (reports / "Safari-2026-12-09-094314.ips").write_text("not Python")
    monkeypatch.setenv(crash_guard.REPORTS_ENV, str(reports))
    monkeypatch.delenv(crash_guard.OFF_ENV, raising=False)
    pytester.makeconftest(CONFTEST)
    pytester.makepyfile(test_inner=INNER)
    result = pytester.runpytest("-p", "no:cacheprovider", "test_inner.py")
    assert result.ret == 1
    out = result.stdout.str()
    assert "CRASH GUARD (#684)" in out and "Python-2026-12-09-094314.ips" in out
    during = out.split("during:")[1].splitlines()[0]
    assert "test_that_crashes" in during and "test_fine" not in during and "test_after" not in during
    assert "dump_frame" in out
    assert "2026-01-01" not in out and "Safari" not in out


def test_a_run_with_no_new_report_passes(pytester, monkeypatch, tmp_path):
    reports = tmp_path / "DiagnosticReports"
    reports.mkdir()
    (reports / "Python-2026-01-01-000000.ips").write_text("earlier")
    monkeypatch.setenv(crash_guard.REPORTS_ENV, str(reports))
    pytester.makeconftest(CONFTEST)
    pytester.makepyfile("def test_fine():\n    pass\n")
    result = pytester.runpytest("-p", "no:cacheprovider")
    assert result.ret == 0
    assert "CRASH GUARD" not in result.stdout.str()


def test_it_can_be_turned_off_for_one_run(pytester, monkeypatch, tmp_path):
    reports = tmp_path / "DiagnosticReports"
    reports.mkdir()
    monkeypatch.setenv(crash_guard.REPORTS_ENV, str(reports))
    monkeypatch.setenv(crash_guard.OFF_ENV, "off")
    pytester.makeconftest(CONFTEST)
    pytester.makepyfile(
        "import os\nfrom pathlib import Path\n\n"
        "def test_x():\n    Path(os.environ['PNV_CRASH_REPORTS_DIR'], 'Python-x.ips').write_text('x')\n")
    assert pytester.runpytest("-p", "no:cacheprovider").ret == 0


def test_a_crash_is_matched_to_the_test_running_then():
    t = time.time()
    windows = [("a", t - 20, t - 10), ("b", t - 9, t + 1), ("c", t + 30, t + 40)]
    assert crash_guard.tests_at(t, windows) == ["b"]
    assert crash_guard.tests_at(t + 20, windows) == ["b (the last test before it)"]
    assert crash_guard.tests_at(None, windows) == []


def test_the_report_is_read(tmp_path):
    t = time.time()
    path = tmp_path / "Python-1.ips"
    path.write_text(_ips(t, pid=7))
    d = crash_guard.describe(path)
    assert abs(d["time"] - t) < 1 and d["pid"] == 7 and d["signal"] == "SIGSEGV"
    assert d["frames"][0] == "Python dump_frame"
    # A report that can't be parsed still counts, timed by the file.
    bad = tmp_path / "Python-2.ips"
    bad.write_text("not json")
    assert crash_guard.describe(bad)["time"] is not None


def test_the_command_line_checks_a_whole_job(tmp_path):
    reports = tmp_path / "DiagnosticReports"
    reports.mkdir()
    env = {"PATH": "/usr/bin:/bin", crash_guard.REPORTS_ENV: str(reports)}
    state = tmp_path / "before.json"

    def run(*a):
        return subprocess.run([sys.executable, str(GUARD), *a], env=env, capture_output=True, text=True, check=False)
    assert run("snapshot", str(state)).returncode == 0
    assert run("check", str(state)).returncode == 0
    (reports / "python3.13-2026-12-09-094314.ips").write_text(_ips(time.time()))
    r = run("check", str(state))
    assert r.returncode == 1 and "python3.13-2026-12-09-094314.ips" in r.stdout
