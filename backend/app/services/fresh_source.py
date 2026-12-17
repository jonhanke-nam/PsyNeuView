"""Load the user's model, and the user's own modules, from their source (#481).

Python's import keeps a compiled copy of each file in ``__pycache__`` and
reuses it while the file's modification time, *to the whole second*, and its
size match what the copy recorded. An edit that lands in the same second as
the previous load and keeps the file's length (``slope=2`` to ``slope=3``)
was therefore run as the old code. What is shown and run must match the file
on disk, so for the user's files we never use that cache:

* :func:`module_spec` gives the model a loader that compiles the file's
  current text every time. Nothing is read from or written to
  ``__pycache__``. Compiling a model file takes a millisecond or two, which
  is noise next to building its Compositions.
* :func:`install` puts a finder in front of Python's own path finder, so a
  module of the user's own that a model imports (one next to the model, or
  anywhere outside Python, the installed packages and PsyNeuView itself) gets
  the same loader. Installed packages, PsyNeuLink among them, keep Python's
  cache: they don't change under a running worker, and compiling them from
  source would slow every start.
* The long-lived sandbox worker keeps imported modules between tasks, so an
  edited helper would otherwise never be imported again. :func:`forget_changed`
  compares each helper's current content with what was compiled, and when any
  differs, drops all of them so the next load imports them afresh. Unchanged
  helpers stay loaded.

Other options considered: hash-checked ``.pyc`` files only apply to files
compiled ahead of time by ``py_compile``, and a timestamp ``.pyc`` already
there would still win; ``sys.dont_write_bytecode`` stops new copies but still
reads an old one; deleting the stale ``.pyc`` before each load races with
other processes and still trusts the same-second check in between.
"""

from __future__ import annotations

import hashlib
import importlib.machinery
import importlib.util
import os
import sys
import sysconfig
import threading

__all__ = ["FreshSourceLoader", "forget_changed", "install", "module_spec"]


class FreshSourceLoader(importlib.machinery.SourceFileLoader):
    """A source loader that always compiles the file's current text."""

    def __init__(self, fullname, path, *, track=True):
        super().__init__(fullname, path)
        self._track = track

    def get_code(self, fullname):
        path = self.get_filename(fullname)
        # The AI assistant's import guard (#179), when installed, vets every
        # source module before it is compiled; this override would bypass
        # its wrapper on SourceFileLoader.get_code, so ask it directly.
        vet = importlib.machinery.SourceFileLoader.get_code.__dict__.get("vet")
        if vet is not None:
            vet(path)
        data = self.get_data(path)
        if self._track:
            _remember(fullname, path, data)
        return self.source_to_code(data, path)


class _GivenTextLoader(FreshSourceLoader):
    """Compiles the text it was given as the file's, which isn't read (#806)."""

    def __init__(self, fullname, path, text: str):
        super().__init__(fullname, path, track=False)
        self._text = text

    def get_data(self, path):
        return self._text.encode("utf-8") if path == self.path else super().get_data(path)


def module_spec(name: str, file_path: str, text: str | None = None):
    """The spec to load the model at ``file_path`` as module ``name``. With
    ``text``, as it would be if the file held that instead (#806).

    Use it in place of ``importlib.util.spec_from_file_location``. Helpers an
    earlier load imported that have since changed are forgotten first.
    """
    forget_changed()
    loader = FreshSourceLoader(name, file_path, track=False) if text is None else _GivenTextLoader(name, file_path, text)
    return importlib.util.spec_from_file_location(name, file_path, loader=loader)


# ── The user's own modules ──────────────────────────────────────────────────

_lock = threading.Lock()
# module name -> (file, sha256 of the text that was compiled)
_helpers: dict[str, tuple[str, str]] = {}


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _remember(name: str, path: str, data: bytes) -> None:
    with _lock:
        _helpers[name] = (path, _sha(data))


def forget_changed() -> list[str]:
    """Drop the user's modules from ``sys.modules`` if any of them changed.

    All are dropped together, not only the changed one: an unchanged helper
    may hold names (``from b import f``) taken from a changed one. Returns
    the names dropped.
    """
    with _lock:
        if not _helpers:
            return []
        changed = False
        for path, digest in _helpers.values():
            try:
                with open(path, "rb") as f:
                    current = _sha(f.read())
            except OSError:
                current = None
            if current != digest:
                changed = True
                break
        if not changed:
            return []
        names = list(_helpers)
        _helpers.clear()
    for name in names:
        sys.modules.pop(name, None)
    return names


def _norm(path: str) -> str:
    return os.path.join(os.path.realpath(path), "")


def _installed_roots() -> list[str]:
    """Where code that isn't the user's lives: Python, installed packages
    (including editable ones, whose folders are on ``sys.path`` from the
    start) and PsyNeuView's own code."""
    roots = {sys.prefix, sys.base_prefix, sys.exec_prefix}
    for key in ("stdlib", "platstdlib", "purelib", "platlib"):
        roots.add(sysconfig.get_paths().get(key) or "")
    try:
        import site
        roots.update(site.getsitepackages())
        roots.add(site.getusersitepackages())
    except (AttributeError, OSError):  # a stripped-down site module
        pass
    roots.add(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/app
    # sys.path as it was before any model ran, which is where editable
    # installs (a PsyNeuLink checkout among them) put their folders. A model's
    # own ``sys.path.insert`` comes later and is not counted, and nor are
    # folders the user named in PYTHONPATH: those hold the user's own code.
    own = {_norm(p) for p in os.environ.get("PYTHONPATH", "").split(os.pathsep) if p}
    roots.update(p for p in sys.path
                 if p and os.path.isabs(p) and os.path.isdir(p) and _norm(p) not in own)
    return [_norm(r) for r in roots if r]


class _UserModuleFinder:
    """Finds modules as Python's path finder does, and hands the user's own
    a :class:`FreshSourceLoader`."""

    def __init__(self, installed: list[str]):
        self._installed = installed
        self._verdicts: dict[str, bool] = {}

    def _is_users(self, origin: str) -> bool:
        folder = os.path.dirname(origin)
        verdict = self._verdicts.get(folder)
        if verdict is None:
            real = _norm(folder)
            verdict = not any(real.startswith(root) for root in self._installed)
            self._verdicts[folder] = verdict
        return verdict

    def find_spec(self, fullname, path=None, target=None):
        spec = importlib.machinery.PathFinder.find_spec(fullname, path, target)
        if (spec is not None and type(spec.loader) is importlib.machinery.SourceFileLoader
                and spec.origin and self._is_users(spec.origin)):
            spec.loader = FreshSourceLoader(fullname, spec.origin)
        return spec

    def invalidate_caches(self):
        self._verdicts.clear()


_finder: _UserModuleFinder | None = None


def install() -> None:
    """Put the user-module finder just ahead of Python's path finder (once)."""
    global _finder
    if _finder is not None:
        return
    _finder = _UserModuleFinder(_installed_roots())
    meta = sys.meta_path
    try:
        at = meta.index(importlib.machinery.PathFinder)
    except ValueError:
        at = len(meta)
    meta.insert(at, _finder)
