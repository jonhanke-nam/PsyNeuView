"""The time limit for building a model when it is opened, and stopping one (#509).

Opening a model runs its file in the model runner and reads what it built.
That has a wall-clock limit, so a model that never finishes building (an
endless loop, a hostile file) cannot hold the runner for ever. It used to be
30 seconds, which a model that takes 3 seconds on a fast Mac can exceed on an
older laptop or one busy with other heavy work, so the open failed.

* The limit is now **120 seconds** by default: generous for a slow open, still
  finite for a runaway one. ``PSYNEUVIEW_OPEN_SECONDS`` sets it, within
  bounds, read when each open starts (so a test or a launcher can change it).
  The same limit covers every task that builds the model without running it
  (show_graph, MDF export, connection options); runs keep their own.
* A build that reaches the limit is stopped, and the message says which limit
  stopped it and how to raise it.
* The person can stop a slow open themselves: Cancel in the status bar ends
  the build (``sandbox.cancel_open``) and the open answers 409, reason
  ``open_cancelled``.

The style follows the model-run limits on the AI assistant branch
(``run_limits.py``, #179): an environment variable within bounds, a message
naming the limit and the variable. That file limits a run's memory, processor
time and processes; this one limits an open's wall-clock time.
"""

from __future__ import annotations

import logging
import os

logger = logging.getLogger(__name__)

OPEN_ENV = "PSYNEUVIEW_OPEN_SECONDS"
OPEN_DEFAULT = 120
#: Low enough for a test to trip it; an hour is the most anyone needs.
OPEN_BOUNDS = (1, 3600)

#: The reasons an open is stopped.
TIME, CANCELLED = "time", "cancelled"


def open_seconds() -> int:
    """The time limit for building a model, in seconds, as configured now."""
    raw = os.environ.get(OPEN_ENV, "").strip()
    if not raw:
        return OPEN_DEFAULT
    try:
        value = int(raw)
    except ValueError:
        logger.warning(f"{OPEN_ENV}={raw!r} isn't a whole number; using {OPEN_DEFAULT}")
        return OPEN_DEFAULT
    low, high = OPEN_BOUNDS
    if not low <= value <= high:
        logger.warning(f"{OPEN_ENV}={value} is outside {low} to {high}; using the nearest bound")
    return max(low, min(value, high))


def time_limit_message(seconds: int) -> str:
    """Why a build was stopped at the limit, and how to raise it."""
    return (
        f"Building the model was stopped after {seconds} seconds, the time limit for opening "
        f"a model. If the model is only slow on this computer, raise {OPEN_ENV} (in seconds) "
        f"before starting PsyNeuView; if it never finishes building, look for a loop that "
        f"doesn't end."
    )


CANCELLED_MESSAGE = "Opening the model was cancelled."


class OpenStopped(RuntimeError):
    """An open the time limit or the person stopped. The app answers 409
    (cancelled) or 422 (time limit), with ``reason`` beside the message."""

    def __init__(self, reason: str, text: str):
        super().__init__(text)
        self.reason = reason
