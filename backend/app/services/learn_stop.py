"""Stopping a training and keeping what it learned (#882).

Stop learning (or ⌘., or the time limit) used to kill the training's worker,
and everything it had learned went with it. Now the job layer first asks the
worker to stop (``STOP_SIGNAL``) and the worker answers with the weights as
they stood after the last epoch that finished, so a stopped training keeps
them, as a stopped run keeps its finished trials. A worker that doesn't
answer within ``GRACE_SECONDS`` is ended as before, keeping nothing.

In the worker (job mode only):

* ``install()`` sets the handler. The signal only marks the stop as asked
  for: raising from a signal handler lands wherever the training is, inside
  PyTorch or PsyNeuLink, and on Linux under load that once left a stopped
  PyTorch training unable to answer. The training stops at the next safe
  point instead: the end of a trial (``check()``, from the trial hook) or of
  an epoch, raising ``LearnStopped`` (a ``BaseException``, so no ``except
  Exception`` in a model or library swallows it).
* ``epoch_done(epoch, value, comp)`` after each epoch keeps a copy of the
  weights and the epoch's value. A partly done epoch is never kept: its
  weights are half-updated.
* ``stopped_result(epochs)`` is the answer for a stopped training.
"""

from __future__ import annotations

import signal

#: The signal the job layer sends to ask a training to stop.
STOP_SIGNAL = signal.SIGUSR1
#: How long the job layer waits for a stopped training to answer.
GRACE_SECONDS = 10


class LearnStopped(BaseException):
    """Stop was asked for. Not an ``Exception``, so nothing swallows it."""


_state: dict = {"epochs": [], "weights": None, "stopping": False, "asked": False}


def _on_signal(signum, frame):
    _state["asked"] = True


def install() -> None:
    """Listen for Stop. Only in a job's own worker, in its main thread."""
    _state.update(epochs=[], weights=None, stopping=False, asked=False)
    signal.signal(STOP_SIGNAL, _on_signal)


def check() -> None:
    """At a safe point (a trial or an epoch ended): stop if Stop was asked for."""
    if _state["asked"] and not _state["stopping"]:
        _state["stopping"] = True
        raise LearnStopped()


def epoch_done(epoch: int, value, comp) -> None:
    """Keep the weights and the value of an epoch that finished, then stop
    here if Stop was asked for."""
    from app.services import trained_weights

    weights = trained_weights.extract(comp)
    _state["epochs"].append(value)
    _state["weights"] = weights
    check()


def finish() -> None:
    """The training is over: a Stop that comes now changes nothing."""
    _state["stopping"] = True
    try:
        signal.signal(STOP_SIGNAL, signal.SIG_IGN)
    except (ValueError, OSError):
        pass


def finished_epochs() -> int:
    return len(_state["epochs"])


def stopped_result(epochs: int) -> dict:
    """What a stopped training answers: the epochs that finished, and the
    weights after the last of them (none if no epoch finished)."""
    from app.services import trained_weights

    done = list(_state["epochs"])
    weights = _state["weights"]
    finite = [v for v in done if v is not None]
    out = {
        "stopped": {"epochsFinished": len(done), "epochs": epochs},
        "epochs": len(done),
        "epochLosses": finite,
        "finalLoss": finite[-1] if finite else None,
    }
    if weights:
        out["trainedWeights"] = trained_weights.to_lists(weights)
    return out
