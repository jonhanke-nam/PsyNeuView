"""A limit on the passes in one trial, so a trial that waits for ever is stopped (#799).

A trial makes passes until its stopping rule is met. Where that depends on a
value (a threshold that is never reached), nothing can be said for certain
beforehand, so the run is watched instead: after ``passes()`` passes in one
trial it is stopped, says which nodes it was waiting for, and keeps what it
recorded, which can be stepped through. The time limit and Stop (#681) end the
worker's process, so they keep only the finished trials.

It only counts. The model's code isn't changed, and a run that ends by itself
does exactly what it did before: the schedulers' steps are passed on as they
are. Each composition's scheduler is counted on its own, so a nested one that
never ends is found too. Not counted: compiled runs, which keep no schedule in
Python, and exact time, where a pass is a moment of model time. The time limit
is there for both.

``PSYNEUVIEW_RUN_PASSES`` overrides the setting (tests and launchers).
"""

from __future__ import annotations

import logging
import os
from contextlib import contextmanager

logger = logging.getLogger(__name__)

ENV = "PSYNEUVIEW_RUN_PASSES"
PASSES = "passes"  # why a run was stopped, beside run_time_limit's


def passes() -> int:
    """The limit as configured now; 0: none."""
    from app.services import app_settings

    raw = os.environ.get(ENV, "").strip()
    if raw:
        try:
            value = int(raw)
            return value if app_settings.valid_pass_limit(value) else app_settings.get_pass_limit()
        except ValueError:
            logger.warning(f"{ENV}={raw!r} isn't a whole number; using the setting")
    return app_settings.get_pass_limit()


class PassLimitReached(Exception):
    """Raised out of a scheduler, through PsyNeuLink, to end the run."""


class Watch:
    """What one run did about its limit. ``stopped`` is None unless it was reached."""

    def __init__(self, limit: int):
        self.limit = limit
        self.stopped: dict | None = None

    @contextmanager
    def ends_here(self):
        """Around the run itself: goes on after it when the limit ended it."""
        try:
            yield
        except Exception:
            # PsyNeuLink may have put an error of its own around it.
            if self.stopped is None:
                raise

    def report(self, finished: int, total: int, epochs: int = 1) -> dict | None:
        """For the answer: the trial it was in, after ``finished`` whole ones."""
        if self.stopped is None:
            return None
        total = total or 1
        out = {**self.stopped, "trial": finished % total + 1, "total": total}
        if epochs > 1:
            out["epoch"] = finished // total + 1
        return {**out, "message": message(out)}


@contextmanager
def watch(limit: int | None):
    """Count the passes of every trial run inside this. Yields a ``Watch``."""
    import psyneulink as pnl

    seen = Watch(limit or 0)
    if not limit:
        yield seen
        return
    Scheduler = pnl.Scheduler
    own = Scheduler.run

    def run(self, *args, **kwargs):
        steps = own(self, *args, **kwargs)
        context = kwargs.get("context")
        time = self.get_clock(context).time if context is not None else None
        for step in steps:
            if time is not None and time.pass_ >= limit and not time.absolute_enabled:
                # Put in the record before it was handed over, and never run.
                self.execution_list[context.execution_id].pop()
                if seen.stopped is None:
                    seen.stopped = _waiting(self, context, limit, step)
                raise PassLimitReached(f"{limit} passes in one trial")
            yield step

    Scheduler.run = run
    try:
        yield seen
    finally:
        Scheduler.run = own


def _waiting(scheduler, context, limit: int, not_run: set) -> dict:
    """What the trial was still waiting for, as far as it can be told. ``not_run``: counted, but stopped before it ran."""
    import psyneulink as pnl

    comp = getattr(scheduler, "composition", None)
    out = {"reason": PASSES, "passes": limit, "composition": getattr(comp, "name", None), "waitingFor": [], "toRun": False}
    try:
        ran = scheduler.counts_total[context.execution_id][pnl.TimeScale.TRIAL]
        never = [n for n in scheduler.nodes if ran.get(n, 0) <= (n in not_run)]
        rule = scheduler.termination_conds[pnl.TimeScale.TRIAL]
        named = _named(rule, set(scheduler.nodes))
        if type(rule).__name__ == "AllHaveRun" and not named:
            named = list(scheduler.nodes)
        still = [n for n in named if n in never]
        out["waitingFor"] = [n.name for n in still or (named if len(named) < len(scheduler.nodes) else [])]
        out["toRun"] = bool(still)
    except Exception:
        logger.exception("Couldn't tell what the trial was waiting for")
    return out


def _named(condition, nodes: set) -> list:
    """The nodes a condition names, in any part of it."""
    found: list = []
    todo = [condition]
    while todo:
        c = todo.pop(0)
        if isinstance(c, (list, tuple)):
            todo += c
        elif isinstance(c, dict):
            todo += c.values()
        elif c in nodes if c.__hash__ else False:
            if c not in found:
                found.append(c)
        elif hasattr(c, "is_satisfied"):
            todo += [getattr(c, "args", ()), getattr(c, "kwargs", {}), getattr(c, "dependency", None), getattr(c, "condition", None)]
    return found


def _and(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def message(stopped: dict) -> str:
    """"Stopped at 1,000 passes in trial 1, waiting for DECISION to run." """
    epoch = f" of epoch {stopped['epoch']}" if stopped.get("epoch") else ""
    text = f"Stopped at {stopped['passes']:,} passes in trial {stopped['trial']}{epoch}"
    if stopped["waitingFor"]:
        text += f", waiting for {_and(stopped['waitingFor'])}{' to run' if stopped['toRun'] else ''}"
    return text + "."
