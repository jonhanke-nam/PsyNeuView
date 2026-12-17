"""What the model runner said about its PsyNeuLink when it started (#816).

The server never imports PsyNeuLink or PyTorch: that took some 300 MB and held
every request up for seconds, and after PsyNeuLink was switched the server went
on describing the copy it had loaded before. The runner, which has to import
them anyway, sends what the server needs with its ready signal
(``sandbox_worker._runner_facts``), each time it starts.

Until it has, nothing is known yet, and every reader says so rather than guess.

Each start takes a ``Ticket``: only the latest start's word is kept, so a runner
that began before a switch of PsyNeuLink (or before another start) can't put
back what it found after the switch was made.
"""

from __future__ import annotations

import threading
from typing import Literal, NamedTuple, Optional, TypedDict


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


class _State:
    """The report, and which runner start may still change it."""

    def __init__(self) -> None:
        self.changed = threading.Condition()
        self.report: Report = {"status": "unknown", "facts": None, "error": None}
        #: Counts starts and switches: only the latest start's word is kept.
        self.generation = 0


class Ticket(NamedTuple):
    """Given to a runner as it starts; what it says is kept only if no runner
    started, and nothing was forgotten, after it."""

    state: _State
    generation: int


_state = _State()


def starting() -> Ticket:
    """A runner is starting. What an earlier one says from now on is out of
    date: two starts can overlap (a restart waits for one already under way),
    and the one that began first may finish last."""
    s = _state
    with s.changed:
        s.generation += 1
        return Ticket(s, s.generation)


def _set(status, facts=None, error=None, ticket: Optional[Ticket] = None) -> bool:
    s = ticket.state if ticket is not None else _state
    with s.changed:
        if ticket is not None and ticket.generation != s.generation:
            # A runner that started before a switch, or before another start:
            # it describes a PsyNeuLink that may no longer be the one in use.
            return False
        s.report = {"status": status, "facts": facts, "error": error}
        s.changed.notify_all()
        return True


def forget() -> None:
    """PsyNeuLink may have changed, and the runner is about to start again.
    A start already under way can't put back what it found."""
    s = _state
    with s.changed:
        s.generation += 1
        s.report = {"status": "unknown", "facts": None, "error": None}
        s.changed.notify_all()


def ready(facts: Facts, ticket: Optional[Ticket] = None) -> bool:
    """Keep what a runner found; False when a later start made it out of date."""
    return _set("ready", facts=facts, ticket=ticket)


def failed(error: str, ticket: Optional[Ticket] = None) -> bool:
    return _set("failed", error=error, ticket=ticket)


def current() -> Report:
    s = _state
    with s.changed:
        return s.report


def facts() -> Optional[Facts]:
    """What the runner said, or None: it hasn't yet, or it couldn't start."""
    return current()["facts"]


def wait(seconds: float) -> Report:
    """The report, waiting up to ``seconds`` for the runner to start. Only for
    work that can't be done without it, and never on the event loop."""
    s = _state
    with s.changed:
        s.changed.wait_for(lambda: s.report["status"] != "unknown", timeout=seconds)
        return s.report
