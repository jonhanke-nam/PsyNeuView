"""The crash guard: a test run that crashes Python fails, naming the test (#684).

Nothing may ever crash on a user's machine, so nothing may crash on a
developer's or a runner's either. On macOS a Python process that crashes
makes the system write a crash report to ``~/Library/Logs/DiagnosticReports``
(``Python-<date>.ips``, or ``python3.13-…``) and may show "Python quit
unexpectedly". The guard lists those reports when the run starts and again
when it ends; any new one fails the run. Each new report is matched, by the
time macOS caught the crash, to the test (or tests) running then.

It is wired three ways:

* **pytest**: ``conftest.py`` registers :class:`CrashGuard`. Under xdist it
  runs in the controller, which sees every worker's test times.
* **Playwright**: ``frontend/e2e/crashGuard.ts`` does the same in the global
  setup and teardown.
* **A whole CI job**: ``python tests/crash_guard.py snapshot FILE`` first and
  ``python tests/crash_guard.py check FILE`` last.

Elsewhere (Linux, Windows) there is no such folder and the guard does
nothing; there a crash shows as a worker's exit signal, which the app
records itself (``app/services/worker_crashes.py``).

``PNV_CRASH_GUARD=off`` turns it off for one run (say, while deliberately
crashing Python by hand). ``PNV_CRASH_REPORTS_DIR`` points it at another
folder (its own tests).
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime
from pathlib import Path

REPORTS_ENV = "PNV_CRASH_REPORTS_DIR"
OFF_ENV = "PNV_CRASH_GUARD"
#: Seconds either side of a test in which a crash counts as that test's.
SLACK = 3.0


def reports_dir() -> Path | None:
    override = os.environ.get(REPORTS_ENV)
    if override:
        return Path(override)
    if sys.platform == "darwin":
        # The real home folder: test runs often set HOME to a temporary one.
        import pwd
        return Path(pwd.getpwuid(os.getuid()).pw_dir) / "Library" / "Logs" / "DiagnosticReports"
    return None


def enabled() -> bool:
    return os.environ.get(OFF_ENV, "").strip().lower() not in ("off", "0", "false", "no")


def is_python_report(name: str) -> bool:
    low = name.lower()
    return low.startswith("python") and low.endswith((".ips", ".crash"))


def snapshot() -> set[str]:
    """The Python crash reports there now."""
    folder = reports_dir()
    if folder is None:
        return set()
    try:
        return {p.name for p in folder.iterdir() if is_python_report(p.name)}
    except OSError:
        return set()


def new_reports(before: set[str]) -> list[Path]:
    folder = reports_dir()
    if folder is None:
        return []
    return sorted(folder / n for n in snapshot() - before)


def describe(path: Path) -> dict:
    """What a report says: when, which process, the signal, the crashing
    thread's top frames. Best effort; a report that can't be read still counts."""
    out: dict = {"file": str(path), "time": None, "pid": None, "process": None, "signal": None, "frames": []}
    try:
        _header, body = path.read_text(errors="replace").split("\n", 1)
        data = json.loads(body)
    except (OSError, ValueError):
        try:
            out["time"] = path.stat().st_mtime
        except OSError:
            pass
        return out
    capture = data.get("captureTime")
    try:
        out["time"] = datetime.strptime(capture, "%Y-%m-%d %H:%M:%S.%f %z").timestamp()
    except (TypeError, ValueError):
        try:
            out["time"] = path.stat().st_mtime
        except OSError:
            pass
    out["pid"] = data.get("pid")
    out["process"] = data.get("procPath")
    out["signal"] = (data.get("exception") or {}).get("signal")
    try:
        images = data.get("usedImages") or []
        thread = data["threads"][data.get("faultingThread", 0)]
        for frame in thread.get("frames", [])[:6]:
            image = images[frame["imageIndex"]].get("name", "?") if frame.get("imageIndex") is not None else "?"
            out["frames"].append(f"{image} {frame.get('symbol', '?')}")
    except (KeyError, IndexError, TypeError):
        pass
    return out


def tests_at(when: float | None, windows: list[tuple[str, float, float]]) -> list[str]:
    """The tests running at ``when`` (else within :data:`SLACK` of it), else the last one before it."""
    if when is None:
        return []
    for slack in (0.0, SLACK):
        hits = [name for name, start, stop in windows if start - slack <= when <= stop + slack]
        if hits:
            return list(dict.fromkeys(hits))
    before = [(stop, name) for name, _, stop in windows if stop <= when]
    return [max(before)[1] + " (the last test before it)"] if before else []


def message(reports: list[Path], windows: list[tuple[str, float, float]]) -> str:
    lines = [f"CRASH GUARD (#684): Python crashed during this run; macOS wrote {len(reports)} crash report(s).",
             "Nothing may ever crash on the user's machine: this is a high-priority bug."]
    for path in reports:
        d = describe(path)
        who = tests_at(d["time"], windows)
        lines.append(f"- {path.name}: {d['signal'] or 'crash'} in pid {d['pid']} ({d['process']})")
        lines.append(f"  during: {', '.join(who) if who else 'no test could be matched by time'}")
        for frame in d["frames"]:
            lines.append(f"    {frame}")
    return "\n".join(lines)


class CrashGuard:
    """The pytest plugin. Registered by ``conftest.py`` in the process that
    runs the session (the controller under xdist)."""

    def __init__(self) -> None:
        self.before: set[str] = set()
        self.windows: dict[str, list[float]] = {}
        self.text: str | None = None

    def pytest_sessionstart(self, session) -> None:
        self.before = snapshot()

    def pytest_runtest_logreport(self, report) -> None:
        start, stop = getattr(report, "start", 0) or 0, getattr(report, "stop", 0) or 0
        if not start:
            return
        w = self.windows.setdefault(report.nodeid, [start, stop])
        w[0], w[1] = min(w[0], start), max(w[1], stop)

    def pytest_sessionfinish(self, session, exitstatus) -> None:
        reports = new_reports(self.before)
        if not reports:
            return
        self.text = message(reports, [(n, a, b) for n, (a, b) in self.windows.items()])
        session.exitstatus = 1

    def pytest_terminal_summary(self, terminalreporter) -> None:
        if self.text:
            terminalreporter.section("crash guard", sep="=", red=True, bold=True)
            terminalreporter.line(self.text)


def register(config) -> None:
    """Called from ``conftest.py``'s ``pytest_configure``."""
    if not enabled() or reports_dir() is None:
        return
    if hasattr(config, "workerinput"):  # an xdist worker: the controller guards
        return
    if config.pluginmanager.has_plugin("pnv-crash-guard"):
        return
    config.pluginmanager.register(CrashGuard(), "pnv-crash-guard")


def _main(argv: list[str]) -> int:
    """``snapshot FILE`` / ``check FILE``, around a whole CI job or script."""
    if len(argv) != 2 or argv[0] not in ("snapshot", "check"):
        print("usage: crash_guard.py snapshot|check FILE", file=sys.stderr)
        return 2
    action, file = argv
    if action == "snapshot":
        Path(file).write_text(json.dumps(sorted(snapshot())))
        print(f"crash guard: {len(snapshot())} earlier Python crash report(s) noted")
        return 0
    try:
        before = set(json.loads(Path(file).read_text()))
    except (OSError, ValueError):
        before = set()
    reports = new_reports(before)
    if not reports:
        print("crash guard: no new Python crash reports")
        return 0
    print(message(reports, []))
    return 1


if __name__ == "__main__":
    sys.exit(_main(sys.argv[1:]))
