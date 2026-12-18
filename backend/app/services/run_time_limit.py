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


def limit_words(seconds: int) -> str:
    """A limit as an adjective: "2-minute", "90-second", "1-hour" (#882)."""
    seconds = int(seconds)
    if seconds >= 3600 and seconds % 3600 == 0:
        return f"{seconds // 3600}-hour"
    if seconds >= 60 and seconds % 60 == 0:
        return f"{seconds // 60}-minute"
    return f"{seconds}-second"


def _trials(n: int) -> str:
    return "1 trial" if n == 1 else f"{n} trials"


def time_limit_message(seconds: int, trial: int | None, total: int | None, cause: str | None,
                       finished: int | None = None) -> str:
    """Why a run was stopped at the limit: a stop, not a failure (#882). Which
    trial, how many finished, the likely cause, and what to do."""
    where = ""
    if trial and total:
        where = f", during trial {trial} of {total}"
    elif trial:
        where = f", during trial {trial}"
    text = f"Stopped at the {limit_words(seconds)} limit for a run{where}"
    if finished is not None and total:
        text += f"; {finished} of {total} trials finished"
    text += "."
    if cause:
        text += f" {cause}"
    text += (" If a trial's inputs are the trouble, change them; if the model is only slow, "
             "raise the limit in Settings ▸ General ▸ Running models.")
    return text


def rest_of_run(carries: list[dict], finished: int, total: int) -> dict | None:
    """Whether a stopped run's remaining trials can be run on their own
    (Run the rest, #882), from the first unfinished one.

    PsyNeuLink carries a node's state from one trial to the next unless told
    to reset it, so the remaining trials, run afresh, give the same answers
    only when no node carries state. Otherwise it says which and why, and
    Run the rest isn't offered: the honest choice is to run them all again."""
    if not total or finished >= total or finished <= 0:
        return None
    if not carries:
        return {"from": finished + 1, "total": total, "safe": True, "why": None}
    first = carries[0]
    more = len(carries) - 1
    others = f" (and {more} other node{'s' if more != 1 else ''})" if more else ""
    why = (f"'{first.get('name', 'a node')}'{others} carries its state from one trial to the next: "
           f"{first.get('why', 'it keeps state')}. Run on their own, trials {finished + 1} to {total} would start "
           f"afresh and give different answers, so run all {total} again instead.")
    return {"from": finished + 1, "total": total, "safe": False, "why": why}


def stopped_message(trial: int | None, total: int | None) -> str:
    if trial and total:
        return f"The run was stopped during trial {trial} of {total}."
    return STOPPED_MESSAGE
