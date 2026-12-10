"""A run's time limit, Stop, and the plain explanation when one ends a run (#681).

On Stroop — Basic, a trial whose inputs are all zero never ends: the
``decision`` node is a DDM that runs until its evidence reaches a threshold
(100), with no noise, and with equal inputs its drift is zero, so it never
gets there. The run then held the model engine for ever and every later
request (run, open, edit) waited behind it.

* **Stop.** While a run is going, Stop (⌘.) ends it: the worker's process is
  asked to end (SIGTERM, then SIGKILL after a short wait) and a fresh one
  takes its place (``sandbox.stop_run``). The run answers 409, reason
  ``stopped``, with the trials that finished before it.
* **A time limit.** A run is stopped after ``run_seconds()``: Settings ▸
  General ▸ Running models, 120 seconds by default (5 to 3600). The run
  answers 422, reason ``time``, saying which trial was running and, when it
  can tell, why it may never finish.
* **Nothing waits for ever.** Either way the engine is a fresh one for the
  next request, and ``POST /api/engine/restart`` stops a run first rather
  than waiting for it.

``PSYNEUVIEW_RUN_SECONDS`` overrides the setting (for tests and launchers),
within the same bounds.
"""

from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

RUN_ENV = "PSYNEUVIEW_RUN_SECONDS"
RUN_DEFAULT = 120
RUN_BOUNDS = (5, 3600)

#: Why a run was stopped.
TIME, STOPPED = "time", "stopped"

STOPPED_MESSAGE = "The run was stopped."


def clamp(value: int) -> int:
    low, high = RUN_BOUNDS
    return max(low, min(int(value), high))


def run_seconds() -> int:
    """The time limit for a run, in seconds, as configured now."""
    raw = os.environ.get(RUN_ENV, "").strip()
    if raw:
        try:
            return clamp(int(raw))
        except ValueError:
            logger.warning(f"{RUN_ENV}={raw!r} isn't a whole number; using the setting")
    from app.services import app_settings

    return app_settings.get_run_time_limit()


def _all_zero(value) -> bool:
    """Whether a trial's input (nested lists of numbers, or a label) is all zeros."""
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return value == 0
    if isinstance(value, (list, tuple)):
        return all(_all_zero(v) for v in value)
    return False


def zero_input_nodes(inputs: dict, trial_index: int) -> tuple[list[str], int]:
    """Which input nodes were given all zeros on trial ``trial_index`` (0-based),
    and how many nodes had a value for that trial."""
    zero, given = [], 0
    for name, trials in (inputs or {}).items():
        if isinstance(trials, list) and trial_index < len(trials):
            given += 1
            if _all_zero(trials[trial_index]):
                zero.append(name)
    return zero, given


def likely_cause(waits: list[dict], inputs: dict, trial_index: int) -> str | None:
    """A plain sentence on why the trial may never end, or None if unsure.

    ``waits`` are the nodes that run until something is reached (the worker
    names them as the run starts): a DDM, or any node that executes until
    finished with a threshold."""
    zero, given = zero_input_nodes(inputs, trial_index)
    trial = trial_index + 1
    parts = []
    if given and len(zero) == given:
        parts.append(f"Every input on trial {trial} is zero.")
    elif zero:
        parts.append(f"On trial {trial}, {', '.join(zero)} {'is' if len(zero) == 1 else 'are'} all zero.")
    for w in waits or []:
        name = w.get("name", "a node")
        kind = w.get("kind") or "node"
        threshold = w.get("threshold")
        noise = w.get("noise")
        at = f" of {threshold:g}" if isinstance(threshold, (int, float)) else ""
        quiet = " With no noise, if" if noise == 0 else " If"
        parts.append(
            f"'{name}' (a {kind}) keeps going until its evidence reaches its threshold{at}.{quiet} "
            f"its inputs give it no drift it never gets there, so the trial never ends."
        )
        break  # the first is enough to say what to look at
    return " ".join(parts) if parts else None


def time_limit_message(seconds: int, trial: int | None, total: int | None, cause: str | None) -> str:
    """Why a run was stopped at the limit: which trial, the likely cause, and
    what to do."""
    where = ""
    if trial and total:
        where = f", during trial {trial} of {total}"
    elif trial:
        where = f", during trial {trial}"
    text = f"The run was stopped after {seconds} seconds, the time limit for a run{where}."
    if cause:
        text += f" {cause}"
    text += (" Change that trial's inputs, or, if the model is only slow, raise the limit in "
             "Settings ▸ General ▸ Running models.")
    return text


def stopped_message(trial: int | None, total: int | None) -> str:
    if trial and total:
        return f"The run was stopped during trial {trial} of {total}."
    return STOPPED_MESSAGE
