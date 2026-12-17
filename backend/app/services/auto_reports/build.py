"""Put an automatic report together, to be looked at (#796). Nothing is sent.

Everything comes from what PsyNeuView already keeps: the crashes
(``worker_crashes``), the last errors (``recent_errors``), the page's activity
log, the versions and :mod:`session_memory`. Only counts, times and fixed words
are taken from those; the words about an error come from :mod:`published`.
Last, :func:`fields.keep` drops whatever isn't on the list.
"""

from __future__ import annotations

import logging
import os
import platform
import re
import statistics
import subprocess
from datetime import UTC, datetime

from app.services import activity_log, recent_errors, startup_phases, worker_crashes
from app.services.auto_reports import choice, fields, published, session_memory

logger = logging.getLogger(__name__)

_DOING = {
    "introspect": "opening a model", "run": "running a model", "learn": "learning", "show_graph": "drawing show_graph",
}
_PART = {
    "psyneulink": "PsyNeuLink", "psyneuview": "PsyNeuView", "model": "the model", "python": "Python",
    "library": "another library",
}
_TAB = "Bottom tabs › "


def _doing(task: object) -> str:
    return _DOING.get(task, "other") if isinstance(task, str) else "other"


def _minute(time: object) -> int | None:
    """Minutes from PsyNeuView's start to an ISO time."""
    try:
        at = datetime.fromisoformat(time).timestamp()
    except (TypeError, ValueError):
        return None
    return max(0, int((at - startup_phases.PROCESS_STARTED_AT) // 60))


def _version(text: object) -> str | None:
    """The public part of a version: a local build's own label is left out."""
    m = re.match(fields.VERSION.pattern, text, re.ASCII) if isinstance(text, str) else None
    return m.group(0) if m else None


def _versions() -> dict:
    from app.services import deployment_mode, settings_info
    from app.services.clone_manager import is_managed_path

    pnl = settings_info.get_psyneulink_info()
    source = "another copy"
    if pnl["source"] == "pypi":
        source = "an official release"
    elif pnl["source"] == "github" and (pnl.get("repo") or "").lower() == published.PSYNEULINK_REPO \
            and pnl.get("branch") == "devel" and (not pnl.get("path") or is_managed_path(pnl["path"])):
        source = "the development version"
    return {
        "psyneuview": _version(settings_info.get_psyneuview_info()["version"]),
        "psyneulink": _version(pnl["version"]),
        "psyneulink_from": source,
        "python": platform.python_version().split("+")[0],
        "runs_in": "the Mac app" if deployment_mode.current_mode() == deployment_mode.MAC_APP else "a browser",
    }


def _mac_model() -> str | None:
    try:
        return subprocess.run(
            ["/usr/sbin/sysctl", "-n", "hw.model"], capture_output=True, text=True, timeout=2,
        ).stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


def _computer() -> dict:
    system = {"Darwin": "macOS", "Linux": "Linux", "Windows": "Windows"}.get(platform.system(), "other")
    version = platform.mac_ver()[0] if system == "macOS" else platform.release()
    digits = re.match(r"\d{1,4}(\.\d{1,4}){0,2}", version or "", re.ASCII)
    machine = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "x86_64", "AMD64": "x86_64"}.get(platform.machine(), "other")
    try:
        import psutil

        memory = round(psutil.virtual_memory().total / 1024**3)
    except Exception:  # noqa: BLE001
        memory = None
    return {
        "system": system,
        "system_version": digits.group(0) if digits else None,
        "mac_model": _mac_model() if system == "macOS" else None,
        "processor": machine,
        "processor_cores": os.cpu_count(),
        "memory_gb": memory,
    }


def _crashes() -> list[dict]:
    return [
        {"minute": _minute(c.get("time")), "kind": c.get("signal_name"), "doing": _doing(c.get("task"))}
        for c in worker_crashes.recent()
    ]


def _error(e: dict) -> dict:
    """One error. Its message is never read: see :mod:`published`."""
    frames = [f for f in e.get("frames") or [] if isinstance(f, dict)]
    ours = [f for f in frames if f.get("owner") in ("psyneulink", "psyneuview")]
    trace = [p for f in ours if (p := published.place(f.get("file"), f.get("line")))]
    last = frames[-1] if frames else {}
    return {
        "doing": _doing(e.get("task")),
        "raised_in": _PART.get(e.get("raisedIn"), "other"),
        "type": published.error_type(e.get("module"), e.get("type")),
        "wording": published.wording(last.get("file"), last.get("line")) if last in ours else None,
        "trace": trace,
    }


def _errors() -> list[dict]:
    """The errors kept, the same one counted once with how many times."""
    seen: dict[str, dict] = {}
    for e in reversed(recent_errors.recent()):  # oldest first
        try:
            one = _error(e)
        except Exception as problem:  # noqa: BLE001 - not certain, so left out
            logger.warning("Left an error out of the report: %s", type(problem).__name__)
            continue
        same = seen.setdefault(repr(one), {"minute": _minute(e.get("time")), "times": 0, **one})
        same["times"] += 1
    return list(seen.values())


def _times(entries: list[dict], kind: str) -> list[dict]:
    ended = [d for e in entries if e.get("kind") == kind and isinstance(d := e.get("data"), dict) and d.get("outcome")]
    seconds = [
        d["durationMs"] / 1000 for d in ended
        if isinstance(d.get("durationMs"), (int, float)) and not isinstance(d["durationMs"], bool)
    ]
    how = [d["outcome"] for d in ended]
    if not how:
        return []
    return [{
        "finished": how.count("ok"), "failed": how.count("failed"), "stopped": how.count("cancelled"),
        "middle_seconds": statistics.median(seconds) if seconds else None,
        "longest_seconds": max(seconds) if seconds else None,
    }]


def _use(entries: list[dict]) -> dict:
    def count(kind: str, starts: str = "") -> int:
        return sum(1 for e in entries if e.get("kind") == kind and str(e.get("text", "")).startswith(starts))

    tabs = [str(e.get("text", "")).removeprefix(_TAB) for e in entries if str(e.get("text", "")).startswith(_TAB)]
    known = next(f for g in fields.FIELDS if g.name == "use" for f in g.facts if f.name == "tabs").type.facts[0].type.words
    return {
        "models_saved": count("model", "Saved "),
        "edits": count("edit"),
        "steps": count("step"),
        "menus": count("menu"),
        "buttons": count("click"),
        "settings_changed": count("setting"),
        "walkthroughs_started": count("walkthrough", "Walkthrough started"),
        "error_messages": sum(
            1 for e in entries
            if e.get("kind") == "notification" and isinstance(e.get("data"), dict) and e["data"].get("type") == "error"
        ),
        "tabs": [{"tab": t, "times": tabs.count(t)} for t in known if t in tabs],
    }


def report() -> dict:
    """What a report would hold now, with only what is on the list."""
    session_memory.note()
    published.check_again()
    entries = activity_log.read()["current"]
    raw = {
        "report": {
            "list_version": fields.LIST_VERSION, "install_id": choice.get()["id"],
            "day": datetime.now(UTC).date().isoformat(),
        },
        "versions": _versions(),
        "computer": _computer(),
        "memory": {"points": session_memory.points()},
        "times": {
            "session_minutes": int(startup_phases.seconds_since_process_start() // 60),
            "start_seconds": startup_phases.ready_after(),
            "runs": _times(entries, "run"),
            "learning": _times(entries, "learn"),
        },
        "crashes": {"list": _crashes()},
        "errors": {"list": _errors()},
        "use": _use(entries),
    }
    kept, problems = fields.keep(raw)
    for problem in problems:
        logger.warning("Left out of the report: %s", problem)
    return kept
