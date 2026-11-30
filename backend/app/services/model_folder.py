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
  import lazily while it runs) and :func:`leave_current` takes it off when
  the task ends. The folder's helpers are kept aside and put back when a
  model from the same folder loads next, unless one of their files changed,
  so a model run again and again doesn't import its helpers every time.
- :func:`on_path` is for the backend process, where several requests can
  load models at once: the folder is on the path only while the model's code
  runs, under a lock, so one request's folder is never another's.

Nothing new is read: the model's folder is where the model itself is read
from, so it is already readable wherever the model is.
"""

from __future__ import annotations

import hashlib
import importlib
import os
import sys
import sysconfig
import threading
import time
from collections import Counter, OrderedDict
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


_installed: tuple[str, ...] | None = None


def _installed_roots() -> tuple[str, ...]:
    """Where code that is not the user's lives: Python itself, every place
    packages are installed, and PsyNeuView's own code. Worked out once."""
    global _installed
    if _installed is None:
        roots = {sys.prefix, sys.base_prefix, sys.exec_prefix,
                 getattr(sys, "base_exec_prefix", sys.exec_prefix)}
        for key in ("stdlib", "platstdlib", "purelib", "platlib"):
            roots.add(sysconfig.get_paths().get(key) or "")
        try:
            import site
            roots.update(site.getsitepackages())
            roots.add(site.getusersitepackages())
        except (AttributeError, OSError):  # a stripped-down site module
            pass
        roots.add(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # app/
        _installed = tuple(sorted({os.path.realpath(r) for r in roots if r}))
    return _installed


def _installed_path(path: str) -> bool:
    return any(_within(path, root) for root in _installed_roots())


def _module_from(module, folder_real: str) -> bool:
    """Is ``module`` the user's own Python code from ``folder_real``?

    Only a ``.py`` file (or a folder without ``__init__.py``) in the folder,
    never anything installed. A model's folder can hold installed code: a
    model in ``backend/`` sits above ``backend/.venv``, and a library model
    sits inside site-packages. Dropping a package imported from there during
    the turn would make it import twice, and compiled extension modules
    (onnx's, via nanobind) refuse that: "an object of the same name already
    exists". Extension modules are never dropped either, for the same reason.
    """
    path = getattr(module, "__file__", None)
    if path:
        return (path.endswith(".py") and _within(path, folder_real)
                and not _installed_path(path))
    # A namespace package (a folder without __init__.py) has no __file__.
    locations = getattr(module, "__path__", None)
    try:
        locations = list(locations or ())
    except TypeError:
        return False
    return bool(locations) and all(
        _within(p, folder_real) and not _installed_path(p) for p in locations
    )


class _Turn:
    """One model's time on the path: what to undo when it ends."""

    def __init__(self, file_path: str):
        self.folder = _folder_of(file_path)
        self.folder_real = os.path.realpath(self.folder)
        self.model_real = os.path.realpath(file_path)
        self.started_ns = time.time_ns()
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

    def end(self) -> dict[str, object]:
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

        dropped = {
            name: module for name, module in list(sys.modules.items())
            if name not in self.modules_before and module is not None
            and _module_from(module, self.folder_real)
        }
        for name in dropped:
            sys.modules.pop(name, None)
        return dropped


# ── The worker: one model at a time ─────────────────────────────────────────

_current: _Turn | None = None

# A folder's helpers, kept while other models have their turns, so a model
# opened again (the usual case: open, run, run again) doesn't import its
# helpers again every task: folder -> {module name: (module, sha256 of its
# file when the turn ended)}. Put back only for the same folder, and only
# when no helper's file has changed since; otherwise all are imported afresh
# (one unchanged helper may hold names taken from a changed one). The most
# recent few folders only.
_kept: "OrderedDict[str, dict[str, tuple[object, str | None]]]" = OrderedDict()
_KEEP_FOLDERS = 8


def _digest(module) -> str | None:
    path = getattr(module, "__file__", None)
    if not path:
        return None
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return "missing"


def _modified_since(module, ns: int) -> bool:
    path = getattr(module, "__file__", None)
    if not path:
        return False
    try:
        return os.stat(path).st_mtime_ns >= ns
    except OSError:
        return True


def _same_file(path: str | None, real: str) -> bool:
    try:
        return bool(path) and os.path.realpath(path) == real
    except (OSError, ValueError):
        return False


def _put_back(folder_real: str) -> None:
    kept = _kept.pop(folder_real, None)
    if not kept:
        return
    if any(_digest(module) != digest for module, digest in kept.values()):
        return  # a helper changed: import them all afresh
    for name, (module, _digest_) in kept.items():
        sys.modules.setdefault(name, module)


def switch_to(file_path: str) -> None:
    """Give ``file_path``'s model the path: end the previous model's turn, if
    any, and put this model's folder first. Call before running its code."""
    global _current
    leave_current()
    _current = _Turn(file_path)
    _put_back(_current.folder_real)


def leave_current() -> list[str]:
    """End the current model's turn (worker). Returns the modules dropped."""
    global _current
    turn, _current = _current, None
    if turn is None:
        return []
    dropped = turn.end()
    if dropped:
        # Not the model itself: it is loaded afresh every time anyway, and
        # keeping it would keep its Compositions alive.
        helpers = {
            n: (m, _digest(m)) for n, m in dropped.items()
            if not _same_file(getattr(m, "__file__", None), turn.model_real)
        }
        # A helper whose file changed during the turn may differ from what
        # was imported; the digest would vouch for the new text. Don't keep.
        if helpers and not any(
            _modified_since(m, turn.started_ns) for m, _ in helpers.values()
        ):
            _kept[turn.folder_real] = helpers
            _kept.move_to_end(turn.folder_real)
        while len(_kept) > _KEEP_FOLDERS:
            _kept.popitem(last=False)
    return list(dropped)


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
