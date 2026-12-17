"""A model that can never finish is not run (#799).

A trial goes on until its stopping rule is met; by default, until every node
has run. Where that can never happen, whatever the inputs, a run is refused,
with the nodes and conditions that cause it.

Only where it is certain: refusing a model that would finish is worse than
missing one that wouldn't. So anything this can't work out (a condition on a
value, a custom one, exact time) counts as possible. ``utils/scheduleChecks.ts``
says the same on the page, before a condition is added; both are held to what
PsyNeuLink did with the same models (``test_schedule_checks.py``).

It reads the schedules ``schedule_reader`` gives, of the model as built for
this run, so it can't be out of date as the page's copy could be.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import wraps
from types import SimpleNamespace
from typing import Callable

logger = logging.getLogger(__name__)

MOST = 5000

#: Each condition on one counter: which counter, its test, its own time scale.
_COUNTS: dict[str, tuple[str, Callable[[int, int], bool], str]] = {
    "AtPass": ("pass", lambda n, x: x == n, "TRIAL"),
    "BeforePass": ("pass", lambda n, x: x < n, "TRIAL"),
    "AfterPass": ("pass", lambda n, x: x > n, "TRIAL"),
    "AfterNPasses": ("pass", lambda n, x: x >= n, "TRIAL"),
    "EveryNPasses": ("pass", lambda n, x: x % n == 0, "TRIAL"),
    "AtTimeStep": ("step", lambda n, x: x == n, "TRIAL"),
    "BeforeTimeStep": ("step", lambda n, x: x < n, "TRIAL"),
    "AfterTimeStep": ("step", lambda n, x: x > n, "TRIAL"),
    "AfterNTimeSteps": ("step", lambda n, x: x >= n, "TRIAL"),
    "AtTrial": ("trial", lambda n, x: x == n, "RUN"),
    "BeforeTrial": ("trial", lambda n, x: x < n, "RUN"),
    "AfterTrial": ("trial", lambda n, x: x > n, "RUN"),
    "AfterNTrials": ("trial", lambda n, x: x >= n, "RUN"),
    "AtRun": ("run", lambda n, x: x == n, "LIFE"),
    "AfterRun": ("run", lambda n, x: x > n, "LIFE"),
    "AfterNRuns": ("run", lambda n, x: x >= n, "LIFE"),
    "AtNCalls": ("calls", lambda n, x: x == n, "TRIAL"),
    "BeforeNCalls": ("calls", lambda n, x: x < n, "TRIAL"),
    "AfterNCalls": ("calls", lambda n, x: x >= n, "TRIAL"),
    "AfterCall": ("calls", lambda n, x: x > n, "TRIAL"),
}
_ALL, _ANY = ("All", "And"), ("Any", "Or")


@dataclass
class _Test:
    """A condition on one counter: which of its values satisfy it."""

    counter: str
    ok: Callable[[int], bool]
    up_to: int
    every: int  # past ``up_to`` it repeats every so many values


def _leaf(kind: str, n: int) -> dict:
    return {"type": kind, "args": {"n": n}}


def _opened(c: dict) -> dict:
    """The ones PsyNeuLink itself builds from others."""
    n = c["args"].get("n")
    both = {"AtTrialNStart": ("AtPass", "AtTrial"), "AtRunNStart": ("AtTrial", "AtRun")}.get(c["type"])
    if c["type"] == "AtTrialStart":
        return _leaf("AtPass", 0)
    if c["type"] == "AtRunStart":
        return _leaf("AtTrial", 0)
    if both:
        return {"type": "All", "args": {"conditions": [_leaf(both[0], 0), _leaf(both[1], n)]}}
    return c


def _parts(c: dict) -> list[dict]:
    return c["args"]["conditions"] if "conditions" in c["args"] else [c["args"]["condition"]]


def _node(v) -> str | None:
    return v["node"] if isinstance(v, dict) and "node" in v else None


def _test_of(given: dict) -> _Test | None:
    """The condition as a test of one counter, or None when it looks at more, or at something else."""
    c = _opened(given)
    kind, args = c["type"], c["args"]
    if kind in _COUNTS:
        name, test, scale = _COUNTS[kind]
        n = args.get("n")
        if isinstance(n, bool) or not isinstance(n, int) or (kind == "EveryNPasses" and n < 1):
            return None
        counter = "|".join([name, _node(args.get("dependency")) or "", args.get("time_scale") or scale])
        return _Test(counter, lambda x: test(n, x), n + 1, n if kind == "EveryNPasses" else 1)
    if kind not in _ALL and kind not in _ANY and kind != "Not":
        return None
    tests = [_test_of(p) for p in _parts(c)]
    if not tests or any(t is None or t.counter != tests[0].counter for t in tests):
        return None
    return _joined(tests, (lambda oks: not oks[0]) if kind == "Not" else all if kind in _ALL else any)


def _joined(tests: list[_Test], how) -> _Test:
    every = 1
    for t in tests:
        every *= t.every
    return _Test(tests[0].counter, lambda x: how([t.ok(x) for t in tests]), max(t.up_to for t in tests), every)


def _unsatisfiable(t: _Test, trial: int) -> bool:
    """No value of its counter satisfies it, in trial number ``trial`` of a run. Too many to try: not known, so False."""
    if t.counter == "trial||RUN":
        return not t.ok(trial)
    last = t.up_to + t.every
    return last <= MOST and not any(t.ok(x) for x in range(last + 1))


def _flat(c: dict) -> list[dict]:
    """The conditions that all have to hold, through any All inside it."""
    c = _opened(c)
    return [f for p in _parts(c) for f in _flat(p)] if c["type"] in _ALL else [c]


def _possible(given: dict, runs: set[str], known: set[str], trial: int = 0) -> bool:
    """Whether it might ever hold in that trial of a run, when only the nodes
    in ``runs`` run in it. True when it can't be told."""
    c = _opened(given)
    kind, args = c["type"], c["args"]

    # After the first trial, a count can have come from an earlier one.
    carried = trial > 0 and (args.get("time_scale", "TRIAL") != "TRIAL" or kind in ("EveryNCalls", "JustRan"))

    def may(v) -> bool:
        name = _node(v)
        return carried or name is None or name not in known or name in runs

    many = args.get("dependencies") or []
    own = _test_of(c)
    if own and _unsatisfiable(own, trial):
        return False
    if kind == "Never":
        return False
    if kind in ("AfterNCalls", "AtNCalls", "EveryNCalls"):
        return args.get("n") == 0 or may(args.get("dependency"))
    if kind in ("AfterCall", "JustRan"):
        return may(args.get("dependency"))
    if kind == "AfterNCallsCombined":
        return args.get("n") == 0 or not many or any(may(v) for v in many)
    if kind == "AllHaveRun":
        return all(may(v) for v in many) if many else carried or known <= runs
    if kind == "NWhen":
        return _possible(args["condition"], runs, known, trial)
    if kind in _ANY:
        return not _parts(c) or any(_possible(p, runs, known, trial) for p in _parts(c))
    if kind in _ALL:
        if not all(_possible(p, runs, known, trial) for p in _parts(c)):
            return False
        # Two tests of one counter that no value passes: pass 1 and pass 3.
        by: dict[str, list[_Test]] = {}
        for t in map(_test_of, _flat(c)):
            if t:
                by.setdefault(t.counter, []).append(t)
        return not any(len(ts) > 1 and _unsatisfiable(_joined(ts, all), trial) for ts in by.values())
    return True


def _known(schedule: dict) -> set[str]:
    return {n["name"] for n in schedule["nodes"] if not n.get("learning")}


def _able(schedule: dict, never: set[str], freed: set[str] = frozenset(), trial: int = 0) -> set[str]:
    """The nodes that can run in that trial: start with none, and add each one those before
    it allow. ``never``: nested compositions that can't finish, so never have
    run. ``freed``: as if they had no condition."""
    known = _known(schedule)
    own = {c["owner"]: c["condition"] for c in schedule["conditions"]}
    runs: set[str] = set()
    grew = True
    while grew:
        grew = False
        for name in known - runs - never:
            condition = None if name in freed else own.get(name)
            if condition is not None:
                can = _possible(condition, runs, known, trial)
            else:
                can = trial > 0 or all(n not in known or n in runs for n in schedule.get("after", {}).get(name, []))
            if can:
                runs.add(name)
                grew = True
    return runs


def _trial_rule(schedule: dict) -> dict | None:
    return next((s for s in schedule["stops"] if s["scale"] == "TRIAL"), None)


def _causes(schedule: dict, trial: int) -> dict:
    """What to change: the conditions that stop nodes from running, or the rule."""
    known, rule = _known(schedule), _trial_rule(schedule)["condition"]
    if not _possible(rule, known, known, trial):
        return {"nodes": [], "rule": True}
    own = {c["owner"]: c["condition"] for c in schedule["conditions"] if c["owner"] in known}
    # Those that can't hold whatever the others do; then those still waiting for each other.
    freed = {n for n, c in own.items() if not _possible(c, known, known, trial)}
    freed |= own.keys() - _able(schedule, set(), freed, trial)
    # A rule that asks for some nodes only: the ones it can't do without.
    needed = {n for n in freed if not _possible(rule, _able(schedule, set(), freed - {n}, trial), known, trial)}
    return {"nodes": [n for n in own if n in (needed or freed)], "rule": False}


_TRIALS = {"AtTrial", "BeforeTrial", "AfterTrial", "AfterNTrials"}


def _turns(schedule: dict, trials: int) -> list[int]:
    """The later trials in which something may be the first not to hold: a
    condition on the trial changes only at its own number, or just after it."""
    out: set[int] = set()

    def look(given: dict) -> None:
        c = _opened(given)
        n = c["args"].get("n")
        if c["type"] in _TRIALS and isinstance(n, int):
            out.update((n, n + 1))
        if "conditions" in c["args"] or "condition" in c["args"]:
            for p in _parts(c):
                look(p)

    for c in [*schedule["conditions"], *schedule["stops"]]:
        look(c["condition"])
    return sorted(t for t in out if 0 < t < trials)


def _fails_at_once(schedule: dict) -> bool:
    """Whether PsyNeuLink might stop the run with an error of its own, before
    it could go on for ever: JustRan, asked before any node has run."""

    def asks(given: dict) -> bool:
        c = given
        return c["type"] == "JustRan" or (("conditions" in c["args"] or "condition" in c["args"]) and any(asks(p) for p in _parts(c)))

    asking = {c["owner"] for c in schedule["conditions"] if asks(c["condition"])}
    if not asking and not any(asks(s["condition"]) for s in schedule["stops"]):
        return False
    first = set(schedule["order"][0]) if schedule.get("order") else set()
    # Safe only after a first step in which something certainly runs.
    runs = first - {c["owner"] for c in schedule["conditions"]}
    return not runs or bool(asking & first) or any(asks(s["condition"]) for s in schedule["stops"])


def never_finishes(schedules: list[dict], schedule: dict, nested: bool = True, trials: int = 1) -> dict | None:
    """None, or why a run of ``schedule`` can't finish: ``{"composition",
    "path", "nodes", "rule", "trial"}``, of the composition at fault, which can
    be one inside it. ``nodes`` are those whose conditions are the cause;
    ``rule``, that the stopping rule itself is; ``trial``, the one that never
    ends (0: no run can finish). ``trials``: how many the run has, when that
    is known. ``nested``: whether a nested composition is run by its own
    schedule (PyTorch runs it another way)."""
    rule = _trial_rule(schedule)
    if schedule.get("mode", "STANDARD") != "STANDARD" or schedule.get("problem") or rule is None:
        return None
    inside = [*schedule["path"], schedule["name"]]
    if any(_fails_at_once(s) for s in [schedule, *(s for s in schedules if s["path"][: len(inside)] == inside)]):
        return None
    stuck = {}
    if nested:
        for s in schedules:
            if s["path"] == inside:
                why = never_finishes(schedules, s)
                if why:
                    stuck[s["name"]] = why
    known = _known(schedule)
    at = {"composition": schedule["name"], "path": schedule["path"], "trial": 0}
    if not _possible(rule["condition"], _able(schedule, set(stuck)), known):
        if stuck and _possible(rule["condition"], _able(schedule, set()), known):
            return next(iter(stuck.values()))  # only the nested one is at fault
        return {**at, **_causes(schedule, 0)}
    # A rule of its own for when a run ends may end it before a later trial.
    if any(s["scale"] == "RUN" and not s.get("default") for s in schedule["stops"]):
        return None
    for trial in _turns(schedule, trials):
        if not _possible(rule["condition"], _able(schedule, set(), trial=trial), known, trial):
            return {**at, "trial": trial, **_causes(schedule, trial)}
    return None


def _and(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def message(why: dict) -> str:
    """Said where the page's own words for the conditions aren't at hand."""
    where = f" in {why['composition']}" if why["path"] else ""
    nodes, trial = why["nodes"], why["trial"]
    which = f"trial {trial + 1}" if trial else "its first trial"
    if nodes:
        conditions = "condition" if len(nodes) == 1 else "conditions"
        cause = f"The {conditions} on {_and(nodes)}{where} can't be met in {which}, so that trial never ends."
    else:
        cause = f"The rule that ends a trial{where} can never be met{f' in {which}' if trial else ''}."
    fix = "them" if len(nodes) > 1 else "it"
    fix = f"Change or remove {fix} in the Inspector, under Scheduling"
    if trial:
        most = "1 trial" if trial == 1 else f"{trial} trials"
        return f"This run can't get past trial {trial}, so it wasn't run. {cause} {fix}, or run {most}."
    return f"This model can never finish, so it wasn't run. {cause} {fix}."


def refusal(comp, module, source: str, nested: bool = True, trials: int = 1) -> dict | None:
    """The answer instead of a run, for a model just built, or None to run it."""
    try:
        import psyneulink as pnl

        from app.services.schedule_reader import read_schedules

        schedules = read_schedules(pnl, module, {comp.name: comp}, source, {}, {})
        top = next((s for s in schedules if s["name"] == comp.name and not s["path"]), None)
        why = never_finishes(schedules, top, nested, trials) if top else None
    except Exception:
        # Never a reason not to run a model.
        logger.exception("Couldn't check whether the model can finish")
        return None
    return {"error": message(why), "neverFinishes": why} if why else None


def _cause(why: dict) -> str:
    return message(why).split("run. ", 1)[-1]


def guard_pytorch() -> None:
    """PsyNeuLink steps through a trial to lay out an AutodiffComposition for
    PyTorch, which show_graph asks for as well as learning. With a schedule
    that never ends, opening the model would hang there; it fails with the
    reason instead, and the model opens without that picture."""
    try:
        from psyneulink.library.compositions.pytorchwrappers import PytorchCompositionWrapper as Wrapper

        steps = Wrapper._get_execution_sets
    except (ImportError, AttributeError):
        return
    if getattr(steps, "pnv_guarded", False):
        return

    @wraps(steps)
    def guarded(self, composition, *args, **kwargs):
        stuck = refusal(composition, SimpleNamespace(), "", nested=False)
        if stuck:
            raise RuntimeError(f"{composition.name} can never finish a trial, which PsyNeuLink needs for its PyTorch form. {_cause(stuck['neverFinishes'])}")
        return steps(self, composition, *args, **kwargs)

    guarded.pnv_guarded = True
    Wrapper._get_execution_sets = guarded
