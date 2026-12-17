"""Reuse a built model in the sandbox worker between runs and opens (#468).

Every run used to execute the model's script again before its first trial:
about 0.9 s of a 1.2 s Stroop run whose trials take 15 ms each. Switching
back to a model a moment ago cost as much as opening it fresh. This module
lets the warm worker keep what it built, and use it again only when doing so
gives exactly what a fresh build would.

Two caches, both living in the worker process that filled them (a worker
restart, which is also how a PsyNeuLink switch takes effect, empties them):

* **Built models** for Run and Learn: the loaded module and its
  Compositions. Each run starts from a copy of the state the model had the
  moment it was built, in an execution context of its own, so nothing one
  run does (results, logs, integrator state, learned weights, random number
  streams) reaches the next. See ``BuiltModel.begin_run``.
* **Introspection answers** for opening a model: the reply itself, which is
  plain data. A switch back to a model already open returns it at once.

Both are keyed on content, never on a file's name or time alone: the model's
source, the content of every other file its build read (the user's own
modules and data files), the PsyNeuLink version, and the request's options
(execution mode, view). Any change is a miss, and the stale entries for that
file are dropped. A build that drew random numbers in a way a fresh build
would draw differently, and that can't be replayed exactly, is never kept:
it is rebuilt every time, as before.

``PSYNEUVIEW_BUILT_MODEL_CACHE`` sets how many built models are kept (0 turns
the cache off; default 3); ``PSYNEUVIEW_INTROSPECT_CACHE`` the same for
introspection answers (default 8). The first run after an open reuses the
open's build (#476); ``PSYNEUVIEW_REUSE_OPEN_BUILD=0`` turns just that off.
"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import pickle
import re
import sys
import sysconfig
import threading
import warnings
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_BUILT_MODELS = 3
DEFAULT_INTROSPECTIONS = 8

# The seed counter wraps here (psyneulink.core.globals.utilities).
_SEED_MODULUS = 2 ** 31


def _env_int(name: str, default: int) -> int:
    try:
        return max(0, int(os.environ.get(name, default)))
    except (TypeError, ValueError):
        return default


def built_model_capacity() -> int:
    return _env_int("PSYNEUVIEW_BUILT_MODEL_CACHE", DEFAULT_BUILT_MODELS)


def introspection_capacity() -> int:
    return _env_int("PSYNEUVIEW_INTROSPECT_CACHE", DEFAULT_INTROSPECTIONS)


# ── What a build read ────────────────────────────────────────────────────

def _excluded_roots() -> tuple[str, ...]:
    """Files under these never count as the model's own: Python itself, the
    installed packages (PsyNeuLink among them, which the version covers), and
    PsyNeuView's own code."""
    roots = {sys.prefix, sys.base_prefix, sys.exec_prefix}
    for key in ("stdlib", "platstdlib", "purelib", "platlib"):
        try:
            roots.add(sysconfig.get_paths()[key])
        except KeyError:
            pass
    try:
        import site
        roots.update(site.getsitepackages())
        roots.add(site.getusersitepackages())
    except Exception:
        pass
    roots.add(str(Path(__file__).resolve().parent.parent))  # backend/app
    roots = {r for r in roots if r}
    return tuple(sorted({os.path.realpath(r) + os.sep for r in roots}
                        | {os.path.abspath(r) + os.sep for r in roots}))


_EXCLUDED: tuple[str, ...] | None = None


def _is_user_file(path: str) -> bool:
    global _EXCLUDED
    if _EXCLUDED is None:
        _EXCLUDED = _excluded_roots()
    if path.startswith(_EXCLUDED):  # the cheap test first: most paths are
        return False
    try:
        real = os.path.realpath(path)
    except (TypeError, ValueError):
        return False
    if "__pycache__" in real or real.endswith((".pyc", ".pyo", ".so", ".dylib")):
        return False
    if real.startswith(_EXCLUDED):
        return False
    return os.path.isfile(real)


def _sha(path: str) -> str | None:
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return None


_module_files: dict[str, str | None] = {}


def _user_modules() -> set[str]:
    """The source file of every imported module that is the user's own. A
    module imported by an earlier build is not read again by a later one, so
    the files a build opens are not enough on their own. (Each module's
    answer is remembered by its file's name: there are thousands, and only
    the user's few are ever kept.)"""
    out = set()
    for mod in list(sys.modules.values()):
        f = getattr(mod, "__file__", None)
        if not isinstance(f, str) or not f.endswith(".py"):
            continue
        if f not in _module_files:
            _module_files[f] = os.path.realpath(f) if _is_user_file(f) else None
        real = _module_files[f]
        if real is not None and os.path.isfile(real):
            out.add(real)
    return out


_recording = threading.local()
_hook_installed = False


def _audit(event, args):
    files = getattr(_recording, "files", None)
    if files is None or event != "open" or not args:
        return
    path, mode = args[0], args[1] if len(args) > 1 else None
    flags = args[2] if len(args) > 2 else 0
    if not isinstance(path, (str, bytes, os.PathLike)):
        return
    if isinstance(mode, str):
        if any(c in mode for c in "wax+"):
            return
    elif isinstance(flags, int) and flags & (os.O_WRONLY | os.O_RDWR):
        return
    files.add(os.fsdecode(path))


def _install_hook():
    global _hook_installed
    if not _hook_installed:
        sys.addaudithook(_audit)
        _hook_installed = True


def pnl_identity() -> str:
    try:
        import psyneulink as pnl
        return f"{getattr(pnl, '__version__', '?')}@{os.path.dirname(pnl.__file__)}"
    except Exception:
        return "none"


def _digest(parts: dict, deps: dict[str, str | None]) -> str:
    h = hashlib.sha256()
    h.update(json.dumps(parts, sort_keys=True, default=str).encode())
    for path in sorted(deps):
        h.update(path.encode())
        h.update(b"\0")
        h.update((deps[path] or "missing").encode())
        h.update(b"\0")
    return h.hexdigest()


# ── Random numbers ───────────────────────────────────────────────────────

class _RngSource:
    """A process-wide random number generator a build may draw from."""

    def __init__(self, name, get_state, set_state, owner, seed_attr):
        self.name = name
        self.get_state = get_state
        self.set_state = set_state
        self.owner = owner
        self.seed_attr = seed_attr

    def fingerprint(self):
        try:
            state = self.get_state()
            if hasattr(state, "numpy"):  # a torch tensor: pickling it isn't stable
                return state.numpy().tobytes()
            return pickle.dumps(state)
        except Exception:
            return None


def _rng_sources() -> list[_RngSource]:
    import random

    import numpy as np

    sources = [
        _RngSource("numpy", np.random.get_state, np.random.set_state, np.random, "seed"),
        _RngSource("random", random.getstate, random.setstate, random, "seed"),
    ]
    torch = sys.modules.get("torch")
    if torch is not None:
        try:
            sources.append(_RngSource(
                "torch", torch.random.get_rng_state, torch.random.set_rng_state, torch, "manual_seed",
            ))
        except AttributeError:
            pass
    return sources


@dataclass
class BuildRecord:
    """What a build did beyond defining objects, so a reuse can do the same."""

    files: set[str] = field(default_factory=set)
    # PsyNeuLink's global seed counter: its value when the build started, the
    # seeds the build drew from it before any reseed (each depends on where
    # the counter stood), and where the build left it.
    seed_start: int = 0
    seed_end: int = 0
    seed_reseeded: bool = False
    drifting_seeds: set[int] = field(default_factory=set)
    # Global generators: the state the build left each in, for those the
    # build seeded itself; and the names of those it drew from unseeded.
    rng_end: dict[str, Any] = field(default_factory=dict)
    rng_unseeded: list[str] = field(default_factory=list)
    # Python's own generator moved, unseeded. PsyNeuLink's type checker
    # (beartype) draws from it on every checked call, building or running,
    # so that alone says nothing; it counts only if the user's code uses it.
    python_random_moved: bool = False
    # Each draw the build made from a PsyNeuLink Component's own generator,
    # by generator: ``id -> (generator, [(method, args, kwargs)])``. The
    # generator is held so its id can't be reused.
    rng_calls: dict[int, tuple] = field(default_factory=dict)
    warnings: list = field(default_factory=list)

    def replayable(self, deps: dict[str, str | None]) -> bool:
        if self.rng_unseeded:
            return False
        return not (self.python_random_moved and _uses_python_random(deps))


class recording_build:
    """Record a build: the files it reads, its seed draws, its global random
    number use and the warnings it gives. Use as a context manager; the
    record is ``.record``. Warnings are recorded and given again, so the
    caller still sees them."""

    def __init__(self, share: bool = False):
        self.record = BuildRecord()
        # Keep the module as soon as it is built, for a run to reuse
        # (``loaded``): set for the open's and show_graph's builds.
        self.share = share
        self._restore: list[Callable[[], None]] = []

    def __enter__(self):
        _install_hook()
        _recording.files = self.record.files
        _recording.current = self
        self._patch_seeds()
        self._patch_rngs()
        self._patch_component_rngs()
        self._warn_ctx = warnings.catch_warnings(record=True)
        self._caught = self._warn_ctx.__enter__()
        warnings.simplefilter("always")
        return self

    def __exit__(self, *exc):
        self._warn_ctx.__exit__(*exc)
        _recording.files = None
        _recording.current = None
        self._settle(self.record)
        for fn in reversed(self._restore):
            fn()
        self.record.warnings = list(self._caught)
        for w in self.record.warnings:
            replay_warning(w)
        return False

    def checkpoint(self) -> BuildRecord:
        """The record as it stands now, mid-recording: what a build that
        ended here would have recorded."""
        rec = copy.copy(self.record)
        rec.files = set(self.record.files)
        rec.drifting_seeds = set(self.record.drifting_seeds)
        rec.rng_calls = {k: (v[0], list(v[1])) for k, v in self.record.rng_calls.items()}
        rec.rng_end = {}
        rec.rng_unseeded = list(self.record.rng_unseeded)
        self._settle(rec)
        rec.warnings = list(self._caught)
        return rec

    def _settle(self, rec: BuildRecord) -> None:
        try:
            from psyneulink.core.globals import utilities
            if int(utilities._seed) != self._expected_seed:
                rec.seed_reseeded = True
            rec.seed_end = int(utilities._seed)
        except Exception:
            pass
        for src, before in self._rng_before:
            after = src.fingerprint()
            if src.name in self._seeded:
                rec.rng_end[src.name] = src.get_state()
            elif after != before:
                if src.name == "random":
                    rec.python_random_moved = True
                elif src.name not in rec.rng_unseeded:
                    rec.rng_unseeded.append(src.name)

    def _patch_seeds(self):
        self._expected_seed = 0
        try:
            from psyneulink.core.components.functions import function as fmod
            from psyneulink.core.globals import utilities
        except Exception:
            return
        rec = self.record
        rec.seed_start = self._expected_seed = int(utilities._seed)
        original = fmod._get_global_seed

        def drawing(offset=1):
            # A counter that isn't where the last draw left it was reseeded
            # by the script: from here on the build's seeds are its own.
            if int(utilities._seed) != self._expected_seed:
                rec.seed_reseeded = True
            value = original(offset)
            self._expected_seed = int(utilities._seed)
            if not rec.seed_reseeded:
                rec.drifting_seeds.add(int(value))
            return value

        fmod._get_global_seed = drawing
        self._restore.append(lambda: setattr(fmod, "_get_global_seed", original))

    def _patch_component_rngs(self):
        """Record every draw from a Component's own generator."""
        try:
            from psyneulink.core.globals import utilities
        except Exception:
            return
        calls = self.record.rng_calls
        for cls in (getattr(utilities, "SeededRandomState", None), getattr(utilities, "_SeededPhilox", None)):
            if cls is None:
                continue
            base = cls.__mro__[1]
            for name in dir(base):
                if name.startswith("_") or name in _NOT_DRAWS:
                    continue
                method = getattr(base, name, None)
                if not callable(method) or name in vars(cls):
                    continue

                def drawing(rng, *args, _m=method, **kwargs):
                    entry = calls.get(id(rng))
                    if entry is None:
                        entry = calls[id(rng)] = (rng, [])
                    entry[1].append((_m, copy.deepcopy(args), copy.deepcopy(kwargs)))
                    return _m(rng, *args, **kwargs)

                setattr(cls, name, drawing)
                self._restore.append(lambda _c=cls, _n=name: delattr(_c, _n))

            # PsyNeuLink copies a generator, state and all, when it copies a
            # context: the copy's draws continue its original's.
            original_copy = cls.__deepcopy__

            def copying(rng, memo, _orig=original_copy):
                dup = _orig(rng, memo)
                entry = calls.get(id(rng))
                if entry is not None:
                    calls[id(dup)] = (dup, list(entry[1]))
                return dup

            cls.__deepcopy__ = copying
            self._restore.append(lambda _c=cls, _f=original_copy: setattr(_c, "__deepcopy__", _f))

    def _patch_rngs(self):
        self._seeded: set[str] = set()
        self._rng_before = []
        for src in _rng_sources():
            before = src.fingerprint()
            self._rng_before.append((src, before))
            original = getattr(src.owner, src.seed_attr, None)
            if original is None:
                continue

            def seeding(*a, _src=src, _orig=original, _before=before, **kw):
                # Drawn from before it was seeded: those draws were unseeded.
                # (Python's generator always moves; see python_random_moved.)
                if (_src.name != "random" and _src.name not in self._seeded
                        and _src.fingerprint() != _before):
                    if _src.name not in self.record.rng_unseeded:
                        self.record.rng_unseeded.append(_src.name)
                self._seeded.add(_src.name)
                return _orig(*a, **kw)

            setattr(src.owner, src.seed_attr, seeding)
            self._restore.append(
                lambda _o=src.owner, _a=src.seed_attr, _f=original: setattr(_o, _a, _f)
            )


# Generator methods that read or set its state rather than drawing from it.
_NOT_DRAWS = {"get_state", "set_state", "seed", "bit_generator", "spawn", "__getstate__", "__setstate__"}

_PY_RANDOM = re.compile(r"^\s*(?:import\s+random\b|from\s+random\s+import\b)", re.MULTILINE)


def _uses_python_random(deps: dict[str, str | None]) -> bool:
    """Whether any of the user's own Python files imports ``random``."""
    for path in deps:
        if not path.endswith(".py"):
            continue
        try:
            if _PY_RANDOM.search(Path(path).read_text(errors="replace")):
                return True
        except OSError:
            continue
    return False


def replay_warning(w) -> None:
    """Give a recorded warning again, to whatever is recording now."""
    try:
        warnings.warn_explicit(w.message, w.category, w.filename or "", int(w.lineno or 0))
    except Exception:
        pass


def dependencies(model_path: str, record: BuildRecord) -> dict[str, str | None]:
    """Content hash of the model and of every user file its build depends on."""
    paths = {os.path.realpath(model_path)}
    paths.update(os.path.realpath(p) for p in record.files if _is_user_file(p))
    paths.update(_user_modules())
    return {p: _sha(p) for p in paths}


# ── Built models ─────────────────────────────────────────────────────────

def _components(root, seen=None):
    """Every Component a Composition's state lives in: the set PsyNeuLink's
    own ``_initialize_from_context`` walks."""
    if seen is None:
        seen = {}
    stack = [root]
    while stack:
        c = stack.pop()
        if id(c) in seen:
            continue
        seen[id(c)] = c
        try:
            stack.extend(c._dependent_components)
        except Exception:
            pass
    return seen


def _state_as_built(compositions) -> list:
    """``(Parameter, execution id, value, history)``, copied, for every
    stateful value in every context the Compositions' parts hold one in.
    Structure (stateful=False: ports, projections) is left out: what a first
    run completes stays completed."""
    from psyneulink.core.globals.parameters import (
        ParameterAlias,
        SharedParameter,
        copy_parameter_value,
    )

    out = []
    seen = set()
    for comp in compositions:
        for c in _components(comp).values():
            for param in _parameters(c):
                if id(param) in seen or isinstance(param, (ParameterAlias, SharedParameter)):
                    continue
                if not getattr(param, "stateful", False):
                    continue
                seen.add(id(param))
                for eid, value in list(param.values.items()):
                    history = param.history.get(eid, NotImplemented)
                    out.append((param, eid, copy_parameter_value(value),
                                None if history is NotImplemented else copy.copy(history)))
    return out


def _module_compositions(module) -> list:
    import psyneulink as pnl

    return [v for v in vars(module).values() if isinstance(v, pnl.Composition)]


def loaded(module, file_path: str) -> None:
    """Called by the worker as soon as a model's script has run, before
    anything else touches it. During an open's (or show_graph's) build, the
    module is kept, just as a run's build would be, so the first run after
    the open can reuse it (#476): ``_opened``."""
    rec = getattr(_recording, "current", None)
    if rec is None or not rec.share or built_model_capacity() <= 0:
        return
    try:
        _keep_opened(module, file_path, rec.checkpoint())
    except Exception:  # noqa: BLE001 - an extra; never let it break an open
        _opened.pop(os.path.realpath(file_path), None)


# The build an open (or show_graph) just made, by file, for the next run.
_opened: dict[str, "BuiltModel"] = {}


def _opened_parts() -> dict:
    return {"kind": "opened", "pnl": pnl_identity()}


def _keep_opened(module, file_path: str, record: "BuildRecord") -> None:
    path = os.path.realpath(file_path)
    _opened.pop(path, None)
    deps = dependencies(file_path, record)
    if not record.replayable(deps):
        return
    entry = BuiltModel(key=("opened", path, None), digest=_digest(_opened_parts(), deps),
                       module=module, record=record, deps=deps)
    entry.snapshot()
    # Not fresh: the open goes on to use the model, and the seed counter
    # moves on before the run, so the run puts both back as for any reuse.
    entry.fresh = False
    if any(calls for _, calls in entry.draws.values()):
        verdict = _verdict(_content_key(file_path, deps), record, _by_owner(entry.as_built))
        if verdict is False:
            return
        entry.drift_safe = bool(verdict)
    if os.environ.get("PSYNEUVIEW_REUSE_OPEN_BUILD", "1") == "0":
        return  # the verdict above still counts; only the reuse is off
    _opened[path] = entry
    while len(_opened) > max(1, built_model_capacity()):
        _opened.pop(next(iter(_opened)))


def _adopt_opened(key: tuple) -> "BuiltModel | None":
    """The open's build of this file, if still current, as a kept build for
    ``key``. Taken once: from then on it is the run's."""
    entry = _opened.pop(key[1], None)
    if entry is None or not _still_current(entry.deps, _opened_parts(), entry.digest):
        return None
    entry.key = key
    entry.digest = _digest(_built_parts(key), entry.deps)
    if (key, entry.digest) in _drift_sensitive:
        return None
    built_models.put(key, entry)
    return entry


def _verdict(ck: str, record: "BuildRecord", groups: dict) -> bool | None:
    """Whether this content's build-time random draws stay out of its state,
    once two builds from different seeds have been seen; None until then.
    Each build that drew offers its state as a witness."""
    if not record.seed_reseeded:
        seen = _witnesses.get(ck)
        if seen is not None and seen[0] != record.seed_start:
            same = _same_state(seen[1], groups)
            if same is not None:
                _verdicts[ck] = same
        else:
            _witnesses[ck] = (record.seed_start, groups)
            while len(_witnesses) > max(1, built_model_capacity()) * 2:
                _witnesses.pop(next(iter(_witnesses)))
    return _verdicts.get(ck)


def _parameters(component):
    params = getattr(component, "parameters", None)
    if params is None:
        return []
    try:
        return list(params)
    except Exception:
        return []


class NotReusable(Exception):
    """This model can't be put back exactly as a fresh build would leave it."""


class NeedsDriftCheck(Exception):
    """A fresh build now would draw other seeds, and this build drew random
    numbers while building: whether those reached its state is not known."""


@dataclass
class BuiltModel:
    key: tuple
    digest: str
    module: Any
    record: BuildRecord
    deps: dict[str, str | None]
    compositions: dict[int, Any] = field(default_factory=dict)
    runs: int = 0
    last_context: dict[int, str] = field(default_factory=dict)
    # Each Parameter's log condition as built: a run sets its own (#768), and
    # a fresh build would start from the script's.
    log_conditions: dict[int, tuple] = field(default_factory=dict)
    # For each Component with a random generator, the draws the build made
    # from the one its runs start from: ``(type, [(method, args, kwargs)])``,
    # or ``(None, [])`` when it made none. Missing: it moved unrecorded.
    draws: dict[int, tuple] = field(default_factory=dict)
    # Each Component's most recent context as built; code that reads a
    # Parameter "now" reads it there, as on a fresh build.
    recent_contexts: dict[int, tuple] = field(default_factory=dict)
    # ``(Parameter, execution id, value, history)`` for every value the
    # build left, copied; put back before each run.
    as_built: list = field(default_factory=list)
    # Just built: the process-wide generators are already where this build
    # left them, so the first run needs only its own context.
    fresh: bool = True
    # A build with other seeds was compared with this one and its state
    # matched, so the numbers drawn while building don't reach the state.
    drift_safe: bool = False

    # For each Composition, where each of its stateful values starts a run:
    # ``id(comp) -> {id(param): (param, value, history)}``, taken from
    # ``as_built`` (no further copy).
    start: dict[int, dict] = field(default_factory=dict)

    def snapshot(self) -> None:
        """Keep the state every Composition has the moment it is built.

        A fresh build's first run starts from the Composition's own context
        where the build left values there, and from the defaults elsewhere
        (PsyNeuLink's ``_initialize_from_context``); ``start`` is the same
        mix, made before anything runs.
        """
        import psyneulink as pnl

        for value in vars(self.module).values():
            if isinstance(value, pnl.Composition):
                self.compositions[id(value)] = value
        for comp in self.compositions.values():
            for c in _components(comp).values():
                for param in _parameters(c):
                    self.log_conditions[id(param)] = (param, param.log_condition)
                if hasattr(c, "most_recent_context"):
                    self.recent_contexts[id(c)] = (c, c.most_recent_context)
                self._note_draws(c, comp)
        # Every value as built, in every context the build left one in. A run
        # writes mostly to its own context, but not only: EGO's learning
        # writes into the defaults (the None context) too, which the next
        # run's context is then copied from. Putting these back before each
        # run undoes whatever an earlier run wrote outside its own context.
        self.as_built = _state_as_built(self.compositions.values())
        by_param: dict[int, dict] = {}
        for param, eid, value, history in self.as_built:
            by_param.setdefault(id(param), {})[eid] = (param, value, history)
        for comp in self.compositions.values():
            own = comp.default_execution_id
            start = {}
            for c in _components(comp).values():
                for param in _parameters(c):
                    held = by_param.get(id(param))
                    if not held:
                        continue
                    chosen = held.get(own) or held.get(None)
                    if chosen is not None:
                        start[id(param)] = chosen
            self.start[id(comp)] = start

    def _note_draws(self, c, comp) -> None:
        params = getattr(c, "parameters", None)
        if params is None or "random_state" not in params or id(c) in self.draws:
            return
        values = params.random_state.values
        # The generator a first run starts from: the Composition's own
        # context's, else the defaults' (as in ``snapshot``).
        source = values[comp.default_execution_id] if comp.default_execution_id in values else values.get(None)
        if source is None:
            self.draws[id(c)] = (None, [])
            return
        calls = self.record.rng_calls.get(id(source))
        if calls is not None:
            self.draws[id(c)] = (type(source), calls[1])
        elif _at_seed_start(source):
            self.draws[id(c)] = (type(source), [])

    def begin_run(self, comp, task: str) -> str:
        """Give ``comp`` a fresh execution context, copied from its state as
        built, and make it the default, so this run sees nothing earlier runs
        did. Returns the context's id."""
        import psyneulink as pnl
        from psyneulink.core.globals import utilities
        from psyneulink.core.globals.context import Context

        if id(comp) not in self.compositions:
            if not isinstance(comp, pnl.Composition):
                raise NotReusable("not a Composition")
            # A Composition reached some other way than module scope: it was
            # snapshotted with the rest only if the module holds it.
            raise NotReusable("composition was not snapshotted")

        rec = self.record
        # Where a fresh build would put the seed counter, and how far its
        # drawn seeds would move from the ones this build drew.
        fresh, self.fresh = self.fresh, False
        start = rec.seed_start if fresh else int(utilities._seed)
        delta = (start - rec.seed_start) % _SEED_MODULUS
        components = _components(comp)
        reseed = []
        start_values = self.start[id(comp)]
        if delta and rec.drifting_seeds:
            for c in components.values():
                params = getattr(c, "parameters", None)
                if params is None or "seed" not in params or "random_state" not in params:
                    continue
                try:
                    seed = int(start_values[id(params.seed)][1])
                except Exception:
                    continue
                if seed not in rec.drifting_seeds:
                    continue
                draws = self.draws.get(id(c))
                if draws is None:
                    # The build moved this generator in a way that wasn't
                    # recorded, so a fresh build's can't be reproduced.
                    raise NotReusable(f"{getattr(c, 'name', c)} drew random numbers while building")
                if draws[1] and not self.drift_safe:
                    raise NeedsDriftCheck()
                reseed.append((c, (seed + delta) % _SEED_MODULUS, draws))
        # Free the previous run's context (results, logs, values).
        previous = self.last_context.get(id(comp))
        if previous is not None:
            try:
                comp._delete_contexts(Context(execution_id=previous))
            except Exception:
                pass
            _forget_scheduler_context(components, previous)

        if not fresh:
            from psyneulink.core.globals.parameters import copy_parameter_value

            for param, eid, value, history in self.as_built:
                param.values[eid] = copy_parameter_value(value)
                if history is not None:
                    param.history[eid] = copy.copy(history)
        for param, condition in self.log_conditions.values():
            if param.log_condition != condition:
                param.log_condition = condition

        self.runs += 1
        run_id = f"psyneuview-{task}-{self.runs}"
        context = Context(execution_id=run_id)
        from psyneulink.core.globals.parameters import copy_parameter_value

        for param, value, history in start_values.values():
            param.values[run_id] = copy_parameter_value(value)
            if history is not None:
                param.history[run_id] = copy.copy(history)
        # Anything not kept as built (parts an earlier run made or remade)
        # starts from its defaults, as PsyNeuLink starts a new context.
        try:
            comp._initialize_from_context(context, Context(execution_id=None), override=False)
        except Exception:  # noqa: BLE001 - the run's own start does the same
            pass
        for c, seed, draws in reseed:
            # The generator a fresh build would have: the next seed from the
            # counter, moved on by the same draws this build made from its own.
            kind, calls = draws
            c.parameters.seed.set(seed, context=context, skip_log=True, skip_history=True)
            if kind is not None:
                rng = kind(seed=[seed])
                for method, args, kwargs in calls:
                    method(rng, *copy.deepcopy(args), **copy.deepcopy(kwargs))
                c.parameters.random_state.values[run_id] = rng
        for c, recent in self.recent_contexts.values():
            if id(c) in components:
                c.most_recent_context = recent
        # Parts made by an earlier run (some PsyNeuLink versions complete a
        # Composition's input ports on its first run) last looked at that
        # run's context, now gone. On a fresh build they would be made in
        # this run's context, so that is where they look.
        for key, c in components.items():
            if key not in self.recent_contexts and hasattr(c, "most_recent_context"):
                try:
                    c.most_recent_context = context
                except Exception:  # noqa: BLE001
                    pass
        comp.default_execution_id = run_id
        self.last_context[id(comp)] = run_id

        if fresh:
            return run_id
        # Leave the process-wide generators where a fresh build leaves them.
        if rec.seed_reseeded:
            utilities.set_global_seed(rec.seed_end)
        else:
            utilities.set_global_seed((start + (rec.seed_end - rec.seed_start)) % _SEED_MODULUS)
        for src in _rng_sources():
            if src.name in rec.rng_end:
                src.set_state(rec.rng_end[src.name])
        for w in rec.warnings:
            replay_warning(w)
        sys.modules["user_model"] = self.module
        return run_id


def _at_seed_start(state) -> bool:
    try:
        fresh = type(state)(seed=state.used_seed)
    except Exception:
        return False
    try:
        a, b = state.get_state(), fresh.get_state()
        return all(
            (x == y).all() if hasattr(x, "all") else x == y for x, y in zip(a, b)
        )
    except AttributeError:
        try:
            return state.bit_generator.state == fresh.bit_generator.state
        except Exception:
            return False


def _forget_scheduler_context(components, execution_id) -> None:
    """Drop a finished run's per-context scheduler bookkeeping."""
    for c in components.values():
        sched = getattr(c, "scheduler", None)
        if sched is None:
            continue
        for attr in ("execution_list", "clocks", "counts_total", "counts_useable",
                     "execution_timestamps", "_last_consideration_queue"):
            store = getattr(sched, attr, None)
            if isinstance(store, dict):
                store.pop(execution_id, None)


@dataclass
class CacheStats:
    hits: int = 0
    misses: int = 0
    not_reusable: int = 0
    evictions: int = 0
    # Why the last model that couldn't be reused couldn't be.
    last_reason: str | None = None


class _Lru:
    def __init__(self, capacity: Callable[[], int]):
        self._capacity = capacity
        self._items: OrderedDict[tuple, Any] = OrderedDict()
        self.stats = CacheStats()

    def get(self, key):
        item = self._items.get(key)
        if item is not None:
            self._items.move_to_end(key)
        return item

    def put(self, key, item):
        cap = self._capacity()
        if cap <= 0:
            return
        self._items[key] = item
        self._items.move_to_end(key)
        while len(self._items) > cap:
            self._items.popitem(last=False)
            self.stats.evictions += 1

    def drop(self, key):
        self._items.pop(key, None)

    def drop_path(self, path: str):
        """Drop every entry for one file: it was edited, or rebuilt."""
        for k in [k for k in self._items if k[1] == path]:
            del self._items[k]

    def clear(self):
        self._items.clear()

    def __len__(self):
        return len(self._items)


built_models = _Lru(built_model_capacity)
introspections = _Lru(introspection_capacity)


def clear() -> None:
    built_models.clear()
    introspections.clear()
    _drift_sensitive.clear()
    _witnesses.clear()
    _verdicts.clear()
    _opened.clear()


def holds(module) -> bool:
    """Whether a kept build is this module (#838): the worker lets go of a
    model after its task only when nothing here keeps it on purpose."""
    return any(getattr(e, "module", None) is module
               for e in (*built_models._items.values(), *_opened.values()))


def _still_current(entry_deps: dict[str, str | None], digest_parts: dict, digest: str) -> bool:
    current = {p: _sha(p) for p in entry_deps}
    if _digest(digest_parts, current) == digest:
        return True
    _forget_changed_modules({p for p in entry_deps if current[p] != entry_deps[p]})
    return False


def _forget_changed_modules(changed: set[str]) -> None:
    """A user module whose file changed is imported again by the rebuild,
    rather than taken from Python's module cache as it was before."""
    for name, mod in list(sys.modules.items()):
        f = getattr(mod, "__file__", None)
        if not isinstance(f, str):
            continue
        real = _module_files[f] if f in _module_files else os.path.realpath(f)
        if real in changed:
            sys.modules.pop(name, None)


def _not_reusable(reason: str) -> None:
    built_models.stats.not_reusable += 1
    built_models.stats.last_reason = reason


def last_reason() -> str | None:
    return built_models.stats.last_reason


def built_key(task: str, file_path: str, execution_mode) -> tuple:
    return (task, os.path.realpath(file_path), str(execution_mode))


def _built_parts(key: tuple) -> dict:
    return {"kind": "built", "task": key[0], "mode": key[2], "pnl": pnl_identity()}


def lookup_built(task: str, file_path: str, execution_mode) -> BuiltModel | None:
    """The built model for this request, if one is kept and still current."""
    if built_model_capacity() <= 0:
        return None
    key = built_key(task, file_path, execution_mode)
    entry = built_models.get(key)
    if entry is None:
        return None
    if not _still_current(entry.deps, _built_parts(key), entry.digest):
        built_models.drop_path(key[1])
        return None
    return entry


def build(task: str, file_path: str, execution_mode, load: Callable[[], Any]) -> tuple[Any, BuiltModel | None, str]:
    """Build the model with ``load()``, recording what the build did.

    Returns ``(module, entry, outcome)``. ``entry`` is the kept model, or None
    when it can't be reused (or the cache is off); ``outcome`` is ``"miss"``,
    ``"not-reusable"`` or ``"off"``.
    """
    key = built_key(task, file_path, execution_mode)
    if built_model_capacity() <= 0:
        return load(), None, "off"
    built_models.drop_path(key[1])
    with recording_build() as rec:
        module = load()
    record = rec.record
    built_models.stats.misses += 1
    deps = dependencies(file_path, record)
    if not record.replayable(deps):
        _not_reusable("it drew from a shared random number generator (" + ", ".join(
            record.rng_unseeded or ["Python's random, which the model imports"]) + ") without seeding it")
        return module, None, "not-reusable"
    entry = BuiltModel(key=key, digest=_digest(_built_parts(key), deps), module=module,
                       record=record, deps=deps)
    if (key, entry.digest) in _drift_sensitive:
        _not_reusable("the random numbers it draws while building reach its state")
        return module, None, "not-reusable"
    try:
        entry.snapshot()
    except Exception as e:
        _not_reusable(f"its state could not be copied ({type(e).__name__}: {e})")
        return module, None, "not-reusable"
    # Opening the model built it too, from another place on the seed counter:
    # if both drew random numbers while building, their states say at once
    # whether those numbers reach the state.
    if any(calls for _, calls in entry.draws.values()):
        verdict = _verdict(_content_key(key[1], deps), record, _by_owner(entry.as_built))
        if verdict is False:
            _drift_sensitive.add((key, entry.digest))
            _not_reusable("the random numbers it draws while building reach its state")
            return module, None, "not-reusable"
        if verdict:
            entry.drift_safe = True
    built_models.put(key, entry)
    return module, entry, "miss"


# The state a build left, for models that drew random numbers while
# building: ``content key -> (seed counter start, groups)``; and what
# comparing two of them showed (``_verdict``).
_witnesses: dict[str, tuple] = {}
_verdicts: dict[str, bool] = {}


def _content_key(path: str, deps: dict) -> str:
    return _digest({"path": os.path.realpath(path), "pnl": pnl_identity()}, deps)


def acquire(task: str, file_path: str, execution_mode, load: Callable[[], Any],
            resolve: Callable[[Any], Any], fresh: bool = False):
    """The model and Composition to run, ready for a run of its own.

    ``load()`` builds the module; ``resolve(module)`` finds the Composition
    (None if there is none). A kept build of the same content is used when it
    can be put back exactly as a fresh build would leave it; otherwise the
    model is built, and kept if it can be.

    Returns ``(module, comp, info)``; ``info`` says how long getting the
    model took and what the cache did: ``hit``, ``opened`` (the build the
    open made, #476), ``miss``, ``rebuilt`` (a
    kept build was compared with a fresh one, see ``_same_state``),
    ``not-reusable`` (with a ``reason``) or ``off``.
    """
    import time

    t0 = time.perf_counter()
    if fresh:
        # Asked for (#473): a build of its own, neither taken nor kept.
        module = load()
        return module, resolve(module), _info(t0, "fresh")
    earlier = None
    reused = "hit"
    entry = lookup_built(task, file_path, execution_mode)
    if entry is None and task == "run" and built_model_capacity() > 0:
        # The first run after an open: the build the open made (#476).
        entry = _adopt_opened(built_key(task, file_path, execution_mode))
        reused = "opened"
    if entry is not None:
        comp = resolve(entry.module)
        if comp is None:
            built_models.stats.hits += 1
            return entry.module, None, _info(t0, reused)
        try:
            entry.begin_run(comp, task)
            built_models.stats.hits += 1
            return entry.module, comp, _info(t0, reused)
        except NeedsDriftCheck:
            earlier = entry
        except NotReusable as e:
            _not_reusable(str(e))
        built_models.drop(entry.key)

    module, entry, outcome = build(task, file_path, execution_mode, load)
    comp = resolve(module)
    if entry is not None and earlier is not None:
        same = _same_state(_by_owner(earlier.as_built), _by_owner(entry.as_built))
        if same:
            entry.drift_safe = True
            outcome = "rebuilt"
        else:
            built_models.drop(entry.key)
            _drift_sensitive.add((entry.key, entry.digest))
            _not_reusable("the random numbers it draws while building reach its state")
            entry, outcome = None, "not-reusable"
    if entry is not None and comp is not None:
        try:
            entry.begin_run(comp, task)
        except NotReusable as e:
            # Still a fresh build: it runs as it is, but isn't kept.
            built_models.drop(entry.key)
            _not_reusable(str(e))
            outcome = "not-reusable"
    return module, comp, _info(t0, outcome)


def _info(t0, outcome: str) -> dict:
    import time

    info = {"seconds": round(time.perf_counter() - t0, 6), "cache": outcome}
    if outcome == "not-reusable":
        info["reason"] = last_reason()
    return info


# Builds (by key and content) whose state was seen to depend on the numbers
# drawn while building: never kept, until the content changes.
_drift_sensitive: set[tuple] = set()

# Parameters a build with other seeds is expected to differ in.
_SEED_PARAMETERS = {"seed", "random_state"}


def _same_state(ga: dict, gb: dict) -> bool | None:
    """Whether two builds of the same content, made with different seeds,
    left the same state apart from the seeds and generators themselves; None
    when they can't be compared (their parts are named differently).

    Each value is matched by where its owner sits in the model, the
    Parameter's name and the context: the builds walk their parts in no fixed
    order.
    """
    if ga.keys() != gb.keys():
        return None
    for key, values in ga.items():
        others = gb[key]
        if len(values) != len(others):
            return False
        if len(values) == 1:
            if not _same_value(values[0], others[0]):
                return False
        elif not all(_same_value(x, y) for x, y in zip(sorted(values, key=repr), sorted(others, key=repr))):
            return False
    return True


def _path(component) -> tuple:
    """A Component's place in the model, the same in any build of it: the
    names up its chain of owners. Functions are numbered by how many have
    been made in the process, so stand for their type alone."""
    try:
        from psyneulink.core.components.functions.function import Function_Base
    except Exception:  # pragma: no cover
        Function_Base = ()
    parts = []
    seen = 0
    while component is not None and seen < 12:
        name = None if isinstance(component, Function_Base) else getattr(component, "name", None)
        parts.append((type(component).__name__, name))
        component = getattr(component, "owner", None)
        seen += 1
    return tuple(parts)


def _by_owner(as_built: list) -> dict:
    groups: dict = {}
    for param, eid, value, _ in as_built:
        if param.name in _SEED_PARAMETERS:
            continue
        owner = getattr(getattr(param, "_owner", None), "_owner", None)
        key = (_path(owner), param.name, eid)
        groups.setdefault(key, []).append(value)
    return groups


def _same_value(a, b) -> bool:
    import numpy as np

    if a is None or b is None:
        return a is b
    if isinstance(a, (bool, int, float, complex, str, bytes, np.number, np.bool_)):
        try:
            return bool(a == b) or (a != a and b != b)  # NaN equals NaN here
        except Exception:
            return False
    if isinstance(a, np.ndarray) or isinstance(b, np.ndarray):
        try:
            a, b = np.asarray(a), np.asarray(b)
        except Exception:
            return False
        if a.shape != b.shape or a.dtype != b.dtype:
            return False
        if a.dtype == object:
            return all(_same_value(x, y) for x, y in zip(a.ravel(), b.ravel()))
        return bool(np.array_equal(a, b, equal_nan=a.dtype.kind in "fc"))
    if isinstance(a, (list, tuple)):
        return (type(a) is type(b) and len(a) == len(b)
                and all(_same_value(x, y) for x, y in zip(a, b)))
    if isinstance(a, dict):
        return (isinstance(b, dict) and len(a) == len(b)
                and all(_same_value(ka, kb) and _same_value(va, vb)
                        for (ka, va), (kb, vb) in zip(a.items(), b.items())))
    # Components, functions and other objects: built the same way from the
    # same source; their own numbers are compared as their own Parameters.
    return type(a) is type(b)


# ── Introspection answers ────────────────────────────────────────────────

def _introspect_parts(params: dict) -> dict:
    return {"kind": "introspect", "params": params, "pnl": pnl_identity()}


@dataclass
class _Answer:
    digest: str
    deps: dict[str, str | None]
    result: dict
    warnings: list


def introspect(params: dict, compute: Callable[[dict], dict]) -> dict:
    """``compute(params)``, or the kept answer to the same question about
    the same content. Developer mode runs the script's own code, so it is
    always computed."""
    file_path = params.get("file_path")
    if params.pop("fresh", False):
        return compute(params)  # asked for (#473): neither taken nor kept
    if introspection_capacity() <= 0 or not file_path or params.get("developer_mode"):
        return compute(params)
    parts = _introspect_parts(params)
    key = ("introspect", os.path.realpath(file_path), json.dumps(params, sort_keys=True, default=str))
    kept = introspections.get(key)
    if kept is not None:
        if _still_current(kept.deps, parts, kept.digest):
            introspections.stats.hits += 1
            for w in kept.warnings:
                replay_warning(w)
            return copy.copy(kept.result)
        introspections.drop_path(key[1])
    introspections.stats.misses += 1
    with recording_build(share=True) as rec:
        result = compute(params)
    record = rec.record
    deps = dependencies(file_path, record)
    if isinstance(result, dict) and result.get("errorDetails"):
        # A build that raised is never kept (#634): what failed may be the
        # worker, not the model, and the next ask must build afresh.
        introspections.stats.not_reusable += 1
        introspections.stats.last_reason = "the build raised an error"
    elif record.replayable(deps) and isinstance(result, dict):
        introspections.put(key, _Answer(_digest(parts, deps), deps, copy.copy(result), record.warnings))
    else:
        introspections.stats.not_reusable += 1
        introspections.stats.last_reason = "it drew from a shared random number generator without seeding it"
    return result


def stats() -> dict:
    return {
        "builtModels": {**built_models.stats.__dict__, "kept": len(built_models),
                        "capacity": built_model_capacity()},
        "introspections": {**introspections.stats.__dict__, "kept": len(introspections),
                           "capacity": introspection_capacity()},
    }


def shared_build(params: dict, compute: Callable[[dict], dict]) -> dict:
    """``compute(params)``, with its build kept for the next run (#476)."""
    if params.pop("fresh", False) or built_model_capacity() <= 0 or not params.get("file_path"):
        return compute(params)
    with recording_build(share=True):
        return compute(params)
