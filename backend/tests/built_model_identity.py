"""Shared helpers for the kept-build tests (#468): run a task the way the
warm worker does, and reduce its reply to what must match a fresh build's."""

import copy
import json
import re

from app.services import built_model_cache, sandbox_worker

# Different on every run of anything: timings, and the cache's own report.
VOLATILE = {"trial_seconds", "build", "captured_warnings"}

# Debugger snapshots only a Composition's first run makes, while it finishes
# initialising its parts (#768's parameter-setting stream is mostly these).
# A kept build has done that once already, so its later runs make none. No
# part of the page reads them; the Run panel's count of dropped
# parameter-setting snapshots is the only visible trace, and it is accurate
# for each run.
FIRST_RUN_ONLY = {"PARAMETER_SETTING", "END_OF_INIT"}


def task(name, params, *, cache=True, monkeypatch=None):
    """One task through the worker's own dispatch, as the warm worker runs it."""
    if monkeypatch is not None:
        monkeypatch.setenv("PSYNEUVIEW_BUILT_MODEL_CACHE", "3" if cache else "0")
    return json.loads(sandbox_worker._handle_one_task(json.dumps({"task": name, "params": params})))


def _sort_sets(value):
    if isinstance(value, dict):
        for k, v in value.items():
            if k == "execution_set" and isinstance(v, list):
                value[k] = sorted(v, key=str)
            else:
                _sort_sets(v)
    elif isinstance(value, list):
        for v in value:
            _sort_sets(v)


def comparable(reply, *, first_run_only=True):
    """The reply without what legitimately differs between two runs.

    Nodes in one execution set run in no fixed order, so each set (and each
    trace step) is compared as a set; EGO's synthesised snapshots also come
    in no fixed order, so snapshots are compared as a multiset. With
    ``first_run_only=False`` the first-run-only snapshots are left out on
    both sides, for comparing a kept build's later run with a fresh one.
    """
    r = copy.deepcopy(reply)
    for key in VOLATILE:
        r.pop(key, None)
    # Learn loads without clearing PsyNeuLink's name registry, so a fresh
    # build's Composition is "name-2", "name-3"... by how many loads came
    # before it in the process (as it always has been); a kept build keeps
    # the name it was built with.
    if isinstance(r.get("pnlCall"), str):
        r["pnlCall"] = re.sub(r"^([^(]*?)-\d+(\.\w+\()", r"\1\2", r["pnlCall"])
    warnings = sorted((w["category"], w["message"]) for w in reply.get("captured_warnings") or [])
    r["warnings"] = warnings
    if isinstance(r.get("executionTrace"), list):
        r["executionTrace"] = [sorted(map(str, step)) for step in r["executionTrace"]]
    _sort_sets(r)
    snaps = r.pop("debuggerSnapshots", None)
    if snaps is not None:
        if not first_run_only:
            snaps = [s for s in snaps if s.get("category") not in FIRST_RUN_ONLY]
            capture = r.get("capture") or {}
            for key in ("snapshots", "snapshotsDropped", "truncated"):
                capture.pop(key, None)
        r["debuggerSnapshots"] = sorted(json.dumps(s, sort_keys=True, default=str) for s in snaps)
    return r


def first_difference(a, b, path="reply"):
    """Where two replies first differ, for a readable failure."""
    if type(a) is not type(b):
        return f"{path}: {type(a).__name__} vs {type(b).__name__}"
    if isinstance(a, dict):
        for k in sorted(set(a) | set(b), key=str):
            if k not in a or k not in b:
                return f"{path}.{k}: only on one side"
            d = first_difference(a[k], b[k], f"{path}.{k}")
            if d:
                return d
        return None
    if isinstance(a, list):
        if len(a) != len(b):
            return f"{path}: {len(a)} items vs {len(b)}"
        for i, (x, y) in enumerate(zip(a, b)):
            d = first_difference(x, y, f"{path}[{i}]")
            if d:
                return d
        return None
    return None if a == b else f"{path}: {str(a)[:80]} vs {str(b)[:80]}"


def clear():
    built_model_cache.clear()
