"""What the model runner said about its PsyNeuLink when it started (#816).

The server never imports PsyNeuLink or PyTorch: that took some 300 MB and held
every request up for seconds, and after PsyNeuLink was switched the server went
on describing the copy it had loaded before. The runner, which has to import
them anyway, sends what the server needs with its ready signal
(``sandbox_worker._runner_facts``), each time it starts.

Until it has, nothing is known yet, and every reader says so rather than guess.
"""

from __future__ import annotations

import threading
from typing import Literal, Optional, TypedDict


class Facts(TypedDict):
    version: str
    torch: bool
    llvm: bool
    debugger_hook: bool
    #: PsyNeuLink's classes and constants, which a star import brings in.
    public_names: list[str]


class Report(TypedDict):
    #: "unknown" until the runner has started with the PsyNeuLink now installed.
    status: Literal["unknown", "ready", "failed"]
    facts: Optional[Facts]
    #: Why PsyNeuLink couldn't be loaded, when it couldn't.
    error: Optional[str]


_changed = threading.Condition()
_report: Report = {"status": "unknown", "facts": None, "error": None}


def _set(status, facts=None, error=None) -> None:
    global _report
    with _changed:
        _report = {"status": status, "facts": facts, "error": error}
        _changed.notify_all()


def forget() -> None:
    """PsyNeuLink may have changed, and the runner is about to start again."""
    _set("unknown")


def ready(facts: Facts) -> None:
    _set("ready", facts=facts)


def failed(error: str) -> None:
    _set("failed", error=error)


def current() -> Report:
    with _changed:
        return _report


def facts() -> Optional[Facts]:
    """What the runner said, or None: it hasn't yet, or it couldn't start."""
    return current()["facts"]


def wait(seconds: float) -> Report:
    """The report, waiting up to ``seconds`` for the runner to start. Only for
    work that can't be done without it, and never on the event loop."""
    with _changed:
        _changed.wait_for(lambda: _report["status"] != "unknown", timeout=seconds)
        return _report
