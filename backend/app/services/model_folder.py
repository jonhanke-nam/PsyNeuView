"""Put a model's own folder first on the import path while it runs.

``python model.py`` puts the folder that holds ``model.py`` first on
``sys.path``, so a model can ``import helpers`` from a file next to it.
PyCharm and every other way of running a script do the same. PsyNeuView loads
the model with ``importlib`` instead, which does not, so such a model failed
to open in PsyNeuView while it ran everywhere else. Now every place that runs
model code (the sandbox worker, warm or started for one task, and the
in-process loaders in the introspector, executor and converter) puts the
model's folder first for that model.

Scoped to the model. The warm worker loads many models one after another, and
two of them may each have a ``helpers.py`` of their own. So when a model's
turn ends, its folder comes off ``sys.path`` again and the modules imported
from that folder are dropped from ``sys.modules``. The next model imports its
own, and an edited helper is read again on the next load. Modules that were
already imported before the model's turn are never dropped.

- :func:`switch_to` is for the worker, which runs one task at a time: the
  folder stays on the path for the rest of the task (a model's function may
  import lazily while it runs) and is taken off when the next model loads.
- :func:`on_path` is for the backend process, where several requests can
  load models at once: the folder is on the path only while the model's code
  runs, under a lock, so one request's folder is never another's.

Nothing new is read: the model's folder is where the model itself is read
from, so it is already readable wherever the model is.
"""

from __future__ import annotations

import importlib
import os
import sys
import threading
from collections import Counter
from contextlib import contextmanager

__all__ = ["on_path", "switch_to", "leave_current"]


def _folder_of(file_path: str) -> str:
    return os.path.dirname(os.path.abspath(file_path))


def _within(path: str | None, folder_real: str) -> bool:
    if not path:
        return False
    try:
        real = os.path.realpath(path)
    except (OSError, ValueError):
        return False
    return real == folder_real or real.startswith(folder_real + os.sep)


def _module_from(module, folder_real: str) -> bool:
    """Was ``module`` loaded from a file (or package folder) in ``folder_real``?"""
    if _within(getattr(module, "__file__", None), folder_real):
        return True
    # A namespace package (a folder without __init__.py) has no __file__.
    locations = getattr(module, "__path__", None)
    try:
        return any(_within(p, folder_real) for p in (locations or ()))
    except TypeError:
        return False


class _Turn:
    """One model's time on the path: what to undo when it ends."""

    def __init__(self, file_path: str):
        self.folder = _folder_of(file_path)
        self.folder_real = os.path.realpath(self.folder)
        self.path_before = list(sys.path)
        self.modules_before = set(sys.modules)
        sys.path.insert(0, self.folder)
        # Python caches what each path entry holds; a helper written since
        # the last look must be found.
        importlib.invalidate_caches()

    def _names_folder(self, entry: str) -> bool:
        try:
            return os.path.realpath(entry) == self.folder_real
        except (OSError, ValueError, TypeError):
            return False

    def end(self) -> list[str]:
        """Take the folder off the path; drop the modules imported from it.

        Every entry for the folder added during the turn is removed, so a
        model that also does ``sys.path.insert(0, os.path.dirname(__file__))``
        (the usual way to get this before) doesn't leave its copy behind for
        the next model. Entries that were there before the turn stay, even one
        naming the folder (the user may have put it on PYTHONPATH).
        """
        allowed = Counter(p for p in self.path_before if self._names_folder(p))
        kept = []
        for entry in sys.path:
            if isinstance(entry, str) and self._names_folder(entry):
                if allowed[entry] <= 0:
                    continue
                allowed[entry] -= 1
            kept.append(entry)
        sys.path[:] = kept

        dropped = [
            name for name, module in list(sys.modules.items())
            if name not in self.modules_before and module is not None
            and _module_from(module, self.folder_real)
        ]
        for name in dropped:
            sys.modules.pop(name, None)
        return dropped


# ── The worker: one model at a time ─────────────────────────────────────────

_current: _Turn | None = None


def switch_to(file_path: str) -> None:
    """Give ``file_path``'s model the path: end the previous model's turn, if
    any, and put this model's folder first. Call before running its code."""
    global _current
    leave_current()
    _current = _Turn(file_path)


def leave_current() -> list[str]:
    """End the current model's turn (worker). Returns the modules dropped."""
    global _current
    turn, _current = _current, None
    return turn.end() if turn is not None else []


# ── The backend process: several requests at once ───────────────────────────

_lock = threading.RLock()


@contextmanager
def on_path(file_path: str):
    """The model's folder is first on the path inside this block only."""
    with _lock:
        turn = _Turn(file_path)
        try:
            yield
        finally:
            turn.end()
