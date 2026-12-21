"""A model worker that crashes is never silent (#684).

A worker process that dies from a crash signal (a segmentation fault, a bus
error, an abort and the like) is recorded here, said in plain words to the
person whose task it was running, and listed in the diagnostics report. The
caller restarts the worker as before; the message says so.

What counts is the signal the process died from, not what we did to it: a
worker PsyNeuView ends itself (a time limit, Stop, Cancel, a run limit) dies
from SIGKILL or SIGTERM, and that is not a crash. SIGXCPU (the processor-time
limit) has its own message in ``run_limits``.

The record is kept in memory for this launch (the newest :data:`KEEP`), written
to the server log, and added to the activity log so a problem report made
after a restart still shows it.
"""

from __future__ import annotations

import logging
import os
import signal
import threading
import time
from datetime import UTC, datetime

logger = logging.getLogger(__name__)

#: The signals a process dies from when it crashes.
CRASH_SIGNALS = {
    getattr(signal, name): name
    for name in ("SIGSEGV", "SIGBUS", "SIGILL", "SIGFPE", "SIGABRT", "SIGTRAP", "SIGSYS")
    if hasattr(signal, name)
}

#: What each crash is called in a message.
_PLAIN = {
    "SIGSEGV": "a segmentation fault",
    "SIGBUS": "a bus error",
    "SIGILL": "an illegal instruction",
    "SIGFPE": "an arithmetic fault",
    "SIGABRT": "an abort",
    "SIGTRAP": "a trap",
    "SIGSYS": "a bad system call",
}

#: How many crashes are kept for the diagnostics report.
KEEP = 20

#: The activity log's kind for a crash, and the "page" it is stored under.
ACTIVITY_KIND = "engine-crash"
ACTIVITY_PAGE = "server"

_lock = threading.Lock()
_recent: list[dict] = []


def returncode_from_wait_status(status: int | None) -> int | None:
    """A raw ``waitpid`` status as a ``Popen.returncode`` (negative for a signal)."""
    if status is None or status < 0:
        return None
    try:
        return os.waitstatus_to_exitcode(status)
    except ValueError:
        return None


def crash_signal(returncode: int | None) -> int | None:
    """The crash signal a process with this return code died from, or None."""
    if returncode is None or returncode >= 0:
        return None
    sig = -returncode
    return sig if sig in CRASH_SIGNALS else None


#: What a task was doing, in a message.
_DOING = {"run": "running the model", "run_script": "running the model's script", "learn": "learning", "introspect": "opening the model",
          "show_graph": "drawing show_graph", "model_facts": "converting the model",
          "mdf_script": "importing the MDF file"}


def message(entry: dict) -> str:
    """The plain words for a crash."""
    what = _PLAIN.get(entry.get("signal_name", ""), "a crash")
    task = entry.get("task")
    doing = _DOING.get(task or "", f"the task '{task}'" if task else "a task")
    return (
        f"The model engine stopped unexpectedly while {doing} ({what}, signal {entry.get('signal')}). "
        "It has been restarted, so you can try again. If it happens again, please use "
        "Report a Problem: the crash is listed in its diagnostics."
    )


def ended_itself(returncode: int | None, *, task: str | None) -> dict:
    """The answer for a worker that ended without a crash, an error or an
    answer (#817): something in the model ended Python, with ``os._exit``."""
    doing = _DOING.get(task or "", "working on the model")
    return {"error": (
        f"Python ended while {doing} (exit code {returncode}), without an error message. Something in the "
        "file, or in a library it uses, ends Python itself, for example with os._exit()."
    )}


def record(returncode: int | None, *, task: str | None, worker: str, model: str | None = None,
           pid: int | None = None) -> dict | None:
    """Record a worker's end when it was a crash; returns the entry, else None."""
    sig = crash_signal(returncode)
    if sig is None:
        return None
    entry = {
        "time": datetime.now(UTC).isoformat(timespec="seconds"),
        "signal": sig,
        "signal_name": CRASH_SIGNALS[sig],
        "task": task,
        "worker": worker,
        # The file's name only: diagnostics carry no paths to the user's files.
        "model": os.path.basename(model) if model else None,
        "pid": pid,
    }
    entry["message"] = message(entry)
    with _lock:
        _recent.append(entry)
        del _recent[:-KEEP]
    logger.error("Model engine crash: %s died from %s during %s (model %s, pid %s)",
                 worker, entry["signal_name"], task, entry["model"], pid)
    _to_activity_log(entry)
    return entry


def _to_activity_log(entry: dict) -> None:
    try:
        from app.services import activity_log
        activity_log.append(ACTIVITY_PAGE, [{
            "t": entry["time"], "kind": ACTIVITY_KIND, "text": entry["message"],
            "data": {k: entry[k] for k in ("signal", "signal_name", "task", "worker", "model")},
        }])
    except Exception as e:  # noqa: BLE001 - a crash record must never raise
        logger.warning("Couldn't add the engine crash to the activity log: %s", e)


class EngineCrashed(RuntimeError):
    """An open or other build whose worker crashed: the app answers with
    the plain message (``main.py``), never a bare server error."""

    def __init__(self, crash: dict, text: str):
        super().__init__(text)
        self.crash = crash


def raise_if_crashed(result) -> None:
    """For a caller that raises on an error: a crash raises :class:`EngineCrashed`."""
    if isinstance(result, dict) and result.get("engine_crash"):
        raise EngineCrashed(result["engine_crash"], result.get("error") or "")


def answer(entry: dict) -> dict:
    """The task's answer for a crash: the plain message, with the record."""
    return {"error": entry["message"], "engine_crash": {k: v for k, v in entry.items() if k != "message"}}


def died(returncode: int | None, *, task: str | None, worker: str, model: str | None = None,
         pid: int | None = None, fallback: str = "Worker process died during execution") -> dict:
    """The answer for a worker that ended without one: a crash's plain
    message when it crashed, else ``fallback``."""
    entry = record(returncode, task=task, worker=worker, model=model, pid=pid)
    return answer(entry) if entry else {"error": fallback}


def recent() -> list[dict]:
    """This launch's crashes, oldest first, for the diagnostics report."""
    with _lock:
        return [dict(e) for e in _recent]


def clear() -> None:
    """Forget the recorded crashes (tests)."""
    with _lock:
        _recent.clear()


def exit_code(proc, seconds: float = 1.0) -> int | None:
    """The process's return code, waiting briefly for it to be reaped."""
    if proc is None:
        return None
    end = time.monotonic() + seconds
    while True:
        code = proc.poll()
        if code is not None or time.monotonic() >= end:
            return code
        try:
            proc.wait(timeout=0.05)
        except Exception:  # noqa: BLE001, S110 - TimeoutExpired, or already reaped
            pass
