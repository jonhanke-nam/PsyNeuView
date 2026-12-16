"""What PsyNeuLink does with schedules that go wrong (#770).

The page warns about contradicting orders, orders against the model's arrows,
and nodes that can never run (frontend/src/utils/scheduleChecks.ts). Its tests
read ``scheduleCases.json``: each model here, its schedule as the app reads
it, and what happened when PsyNeuLink ran it. This test makes the same file
again from real runs, so a warning can't drift from what PsyNeuLink does.

A model that can never finish isn't run at all (#799): here, every one refused
has to have hung in its very first trial, in either order PsyNeuLink could
have taken (``app/services/never_finishes.py``).

Write it again with PNV_WRITE_CASES=1. No trial can go on for ever: each is
stopped after a set number of passes, and the program from outside.
"""

import importlib
import json
import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).parent.parent
# Not a plain import: the built-model cache reads this file as one of a model's
# own once it is loaded, and one that imports Python's random is never kept.
Random = importlib.import_module("random").Random
FILE = BACKEND.parent / "frontend" / "src" / "utils" / "__fixtures__" / "scheduleCases.json"

# A feeds B feeds C, and D stands alone. {name: [(node, condition)] or with a stopping rule}
CHAIN = ["AB", "BC"]
CASES = {
    "no conditions": ([], None),
    "two different passes": ([("B", "All(pnl.AtPass(1), pnl.AtPass(3))")], None),
    "two passes, either": ([("B", "Any(pnl.AtPass(1), pnl.AtPass(3))")], None),
    "two passes, nested": ([("B", "All(pnl.AtPass(1), pnl.All(pnl.AfterPass(0), pnl.AtPass(3)))")], None),
    "a pass before and after": ([("B", "All(pnl.BeforePass(2), pnl.AfterPass(1))")], None),
    "odd and even": ([("B", "All(pnl.EveryNPasses(2), pnl.Not(pnl.EveryNPasses(2)))")], None),
    "every second and every third": ([("B", "All(pnl.EveryNPasses(2), pnl.EveryNPasses(3), pnl.AfterPass(0))")], None),
    "passes of a trial and of a run": ([("B", "All(pnl.AtPass(1), pnl.AtPass(5, pnl.TimeScale.RUN))")], None),
    "two counts of one node": ([("B", "All(pnl.AtNCalls(A, 1), pnl.AtNCalls(A, 3))")], None),
    "counts of two nodes": ([("B", "All(pnl.AtNCalls(A, 2), pnl.AtNCalls(D, 2))")], None),
    "each waits for the other": ([("A", "AfterNCalls(D, 1)"), ("D", "AfterNCalls(A, 1)")], None),
    "three in a ring": ([("A", "AfterNCalls(D, 1)"), ("B", "EveryNCalls(A, 1)"), ("D", "AllHaveRun(A, B)")], None),
    "one may start without the other": ([("A", "AfterNCalls(D, 1)"), ("D", "Any(pnl.AtPass(0), pnl.AfterNCalls(A, 1))")], None),
    "a node waits for itself": ([("D", "EveryNCalls(D, 1)")], None),
    "a node runs until it has run": ([("D", "BeforeNCalls(D, 2)")], None),
    "every node has run": ([("B", "AllHaveRun()")], None),
    "never": ([("B", "Never()")], None),
    "never, with a stopping rule": ([("B", "Never()")], "AfterPass(1)"),
    "never, stopping on it": ([("B", "Never()")], "AfterNCalls(C, 1)"),
    "not always": ([("B", "Not(pnl.Always())")], None),
    "not at two passes": ([("B", "All(pnl.Not(pnl.AtPass(0)), pnl.Not(pnl.AtPass(1)))")], None),
    "only the first never": ([("B", "NWhen(pnl.Never(), 2)")], None),
    "first of two trials": ([("B", "AtTrialNStart(1)")], "AfterPass(1)"),
    "two trials at once": ([("B", "All(pnl.AtTrial(0), pnl.AtTrial(1))")], "AfterPass(1)"),
    "from the third trial": ([("B", "AtTrial(2)")], None),
    "after the first trial": ([("B", "AfterNTrials(1)")], None),
    "not in the first trial": ([("B", "Not(pnl.AtTrial(0))")], None),
    "at the second trial, by pass": ([("B", "AtTrialNStart(1)")], None),
    "in the first trial only": ([("B", "AtTrial(0)")], None),
    "in the first two trials only": ([("B", "BeforeTrial(2)")], None),
    "at the start of a run only": ([("B", "AtRunStart()")], None),
    "not in the second trial": ([("B", "Not(pnl.AtTrial(1))")], None),
    "in the first trial, or on a pass": ([("B", "Any(pnl.AtTrial(0), pnl.AtPass(2))")], None),
    "in the first trial only, after one that has run in it": ([("A", "AtTrial(0)"), ("B", "AfterNCalls(A, 1, pnl.TimeScale.RUN)")], "AfterNCalls(B, 1)"),
    "in the first trial only, stopping on one after it": ([("A", "AtTrial(0)"), ("B", "AfterNCalls(A, 1)")], "AfterNCalls(B, 1)"),
    "in the first trial only, in a run that ends with it": ([("B", "AtTrial(0)")], None, "AfterNTrials(1)"),
    "from the third trial, or on a pass": ([("B", "Any(pnl.AtTrial(2), pnl.AtPass(1))")], None),
    "from the third trial, with a stopping rule": ([("B", "AtTrial(2)")], "AfterPass(1)"),
    "stopping on a node from the third trial": ([("B", "AtTrial(2)")], "AfterNCalls(B, 1)"),
    "stopping on one of two that never run": ([("B", "Never()"), ("D", "Never()")], "AfterNCalls(D, 1)"),
    "a stopping rule never met": ([], "Never()"),
    "a stopping rule on two passes": ([], "All(pnl.AtPass(1), pnl.AtPass(3))"),
    "in the second run": ([("B", "AtRun(1)")], None),
    "just ran, in the first step": ([("A", "JustRan(D)")], None),
    "just ran, in a later step": ([("B", "JustRan(A)")], None),
    "just ran, in the first step, and never": ([("A", "JustRan(D)"), ("B", "Never()")], None),
    "just ran, in a later step, and never": ([("B", "JustRan(A)"), ("D", "Never()")], None),
    "finished": ([("B", "All(pnl.WhenFinished(A), pnl.AfterNCalls(A, 3))")], None),
    # The order
    "before and after": ([("A", "BeforeNode(D)"), ("A", "AfterNode(D)")], None),
    "after and before": ([("A", "AfterNode(D)"), ("A", "BeforeNode(D)")], None),
    "each before the other": ([("A", "BeforeNode(D)"), ("D", "BeforeNode(A)")], None),
    "with and before": ([("A", "WithNode(D)"), ("A", "BeforeNode(D)")], None),
    "before and with": ([("A", "BeforeNode(D)"), ("A", "WithNode(D)")], None),
    "after and free of": ([("D", "AfterNode(A)"), ("D", "RemoveEdgeFrom(A)")], None),
    "orders that agree": ([("D", "AfterNode(A)"), ("D", "BeforeNode(C)")], None),
    "against an arrow": ([("A", "AfterNode(B)")], None),
    "against two arrows": ([("C", "BeforeNode(A)")], None),
    "with the node it feeds": ([("A", "WithNode(B)")], None),
    "along an arrow": ([("B", "AfterNode(A)")], None),
}
# Orders that only go round in a circle together, in a model with no arrows.
APART = {"round in a circle": ([("A", "BeforeNode(B)"), ("B", "BeforeNode(C)"), ("C", "BeforeNode(A)")], None)}

# Inside another composition: A, then INNER (C feeds D, both conditioned here), then B.
NESTED = {
    "inside, no conditions": ([], [], None),
    "inside, never": ([], [("D", "Never()")], None),
    "inside, never, that isn't waited for": ([("INNER", "Never()")], [("D", "Never()")], "AfterNCalls(A, 1)"),
    "inside, never, with its own rule": ([], [("D", "Never()")], None, "AfterPass(1)"),
    "inside, from its second trial": ([], [("D", "AtTrial(1)")], None),
    "outside, never": ([("B", "Never()")], [], None),
    "the nested one never": ([("INNER", "Never()")], [], None),
    "inside and outside, never": ([("B", "Never()")], [("D", "Never()")], None),
}

PASSES = 60  # more than any case's numbers need
RUNNER = """
import importlib.util, json, sys, warnings
from pathlib import Path
warnings.filterwarnings('ignore')
import psyneulink as pnl
from graph_scheduler import scheduler
from app.services.never_finishes import never_finishes
from app.services.introspector import _build_line_map, _build_name_index
from app.services.fresh_source import module_spec
from app.services.schedule_reader import read_schedules
folder, passes = Path(sys.argv[1]), int(sys.argv[2])
class StillGoing(Exception): pass
# Nodes in one step are checked in a Python set's order, which is chance: so
# each model is run with them in order of name, and again in the other order.
backwards = [False]
looked = [0]  # steps looked at since the trial began, in nested compositions too
class Step(set):
    def __iter__(self):
        looked[0] += 1
        if looked[0] > 40 * passes: raise StillGoing
        return iter(sorted(set.__iter__(self), key=lambda n: n.name, reverse=backwards[0]))
build = scheduler._build_consideration_queue
scheduler._build_consideration_queue = lambda *a, **k: [Step(step) for step in build(*a, **k)]
def tried(source):
    pnl.clear_registry()
    looked[0] = 0
    path = folder / 'model.py'; path.write_text(source)
    spec = module_spec('m', str(path))  # never a cached copy of the last model
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    schedules = read_schedules(pnl, m, {'comp': m.comp}, source, _build_line_map(source), _build_name_index(source, vars(m)))
    schedule = schedules[0]
    said = lambda why: why and dict(composition=why['composition'], nodes=why['nodes'], rule=why['rule'], trial=why['trial'])
    base = dict(schedule=schedule, refused=said(never_finishes(schedules, schedule)), refusedOf3=said(never_finishes(schedules, schedule, trials=3)))
    if len(schedules) > 1: base['schedules'] = schedules
    seen = [0]
    trials = [0]
    def after_pass():
        seen[0] += 1
        if seen[0] > passes: raise StillGoing
    def new_trial(): seen[0] = looked[0] = 0; trials[0] += 1
    inputs = {n: [[1.]] * 3 for n in m.comp.get_nodes_by_role(pnl.NodeRole.INPUT)}
    still = False
    try:
        for _ in range(2): m.comp.run(inputs=inputs, call_after_pass=after_pass, call_before_trial=new_trial)
    except StillGoing: still = True
    except Exception as e:  # PsyNeuLink itself failed: nothing to learn about the nodes
        return dict(**base, fails=type(e).__name__)
    first = still and trials[0] == 1
    endless = trials[0] - 1 if still and trials[0] <= 3 else None
    assert all(type(step) is Step for step in m.comp.scheduler.consideration_queue)
    ran = {n.name for step in m.comp.scheduler.execution_list.get('comp', []) for n in step}
    looked[0] = 0
    if still:  # a trial that never ends hides the later ones: end them, to see whether the node ever runs
        m.comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: pnl.AfterNPasses(12)}
        try:
            for _ in range(2): m.comp.run(inputs=inputs, call_before_trial=new_trial)
        except StillGoing: pass  # held up inside a nested one: nothing after it runs
        except Exception as e:
            return dict(**base, fails=type(e).__name__, firstNeverEnds=first, endless=endless)
        ran |= {n.name for step in m.comp.scheduler.execution_list.get('comp', []) for n in step}
    return dict(**base, firstNeverEnds=first, endless=endless, neverRan=[n['name'] for n in schedule['nodes'] if n['name'] not in ran], stillGoing=still)
out = {}
for name, source in json.loads(sys.stdin.read()).items():
    results = []
    for backwards[0] in (False, True): results.append(tried(source))
    one, other = results
    if 'fails' in one or 'fails' in other:
        out[name] = dict(one if 'fails' in one else other, firstNeverEnds=False, endless=None)
    else:  # never ran: in neither order; may not stop: in either
        ends = [one['endless'], other['endless']]
        out[name] = dict(one, firstNeverEnds=one['firstNeverEnds'] and other['firstNeverEnds'], endless=None if None in ends else max(ends), neverRan=[n for n in one['neverRan'] if n in other['neverRan']],
                         stillGoing=one['stillGoing'] or other['stillGoing'])
print('RESULT' + json.dumps(out))
"""


def model(arrows, conditions, stop, end=None):
    lines = ["import psyneulink as pnl", ""]
    lines += [f"{n} = pnl.TransferMechanism(name='{n}')" for n in "ABCD"]
    lines += ["comp = pnl.Composition(name='comp')", "comp.add_nodes([A, B, C, D])"]
    lines += [f"comp.add_projection(pnl.MappingProjection(sender={a}, receiver={b}), sender={a}, receiver={b})" for a, b in arrows]
    lines += [f"comp.scheduler.add_condition({n}, pnl.{c})" for n, c in conditions]
    if stop or end:
        rules = [f"pnl.TimeScale.{scale}: pnl.{c}" for scale, c in (("TRIAL", stop), ("RUN", end)) if c]
        lines.append(f"comp.scheduler.termination_conds = {{{', '.join(rules)}}}")
    return "\n".join(lines) + "\n"


def nested(outside, inside, stop, inner_stop=None):
    lines = ["import psyneulink as pnl", ""]
    lines += [f"{n} = pnl.TransferMechanism(name='{n}')" for n in "ABCD"]
    lines += ["INNER = pnl.Composition(name='INNER', pathways=[[C, D]])", "comp = pnl.Composition(name='comp', pathways=[[A, INNER, B]])"]
    lines += [f"INNER.scheduler.add_condition({n}, pnl.{c})" for n, c in inside]
    lines += [f"comp.scheduler.add_condition({n}, pnl.{c})" for n, c in outside]
    for name, rule in (("comp", stop), ("INNER", inner_stop)):
        if rule:
            lines.append(f"{name}.scheduler.termination_conds = {{pnl.TimeScale.TRIAL: pnl.{rule}}}")
    return "\n".join(lines) + "\n"


def tried(models, folder, timeout=300):
    done = subprocess.run(
        [sys.executable, "-W", "ignore", "-c", RUNNER, str(folder), str(PASSES)], input=json.dumps(models),
        capture_output=True, text=True, timeout=timeout, env={**os.environ, "PYTHONPATH": str(BACKEND)})
    line = next((x for x in done.stdout.splitlines() if x.startswith("RESULT")), None)
    assert line, done.stderr[-3000:]
    return json.loads(line[6:])


def at_random(seed):
    """A model with conditions put together by chance, to try warnings no one thought of."""
    rng = Random(seed)

    def one(depth=0):
        kind = rng.choice(["pass", "pass", "calls", "calls", "calls", "every", "have", "trial", "simple", "join", "not"])
        node = rng.choice("ABCD")
        if kind == "pass":
            return f"{rng.choice(['AtPass', 'BeforePass', 'AfterPass', 'AfterNPasses', 'EveryNPasses'])}({rng.randint(1, 3)})"
        if kind == "calls":
            return f"{rng.choice(['AtNCalls', 'BeforeNCalls', 'AfterNCalls', 'AfterCall'])}({node}, {rng.randint(1, 3)})"
        if kind == "every":
            return rng.choice([f"EveryNCalls({node}, {rng.randint(1, 2)})", f"JustRan({node})"])
        if kind == "have":
            return f"AllHaveRun({', '.join(rng.sample('ABCD', rng.randint(1, 3)))})"
        if kind == "trial":
            return f"{rng.choice(['AtTrial', 'AfterTrial', 'BeforeTrial'])}({rng.randint(0, 2)})"
        if kind == "simple" or depth > 1:
            return rng.choice(["Never()", "Always()", "AtTrialStart()"])
        if kind == "not":
            return f"Not(pnl.{one(depth + 1)})"
        return f"{rng.choice(['All', 'All', 'Any'])}(pnl.{one(depth + 1)}, pnl.{one(depth + 1)})"

    conditions = [(n, one()) for n in rng.sample("ABCD", rng.randint(1, 3))]
    return model(rng.choice([CHAIN, [], ["AB", "AC"]]), conditions, rng.choice([None, None, "AfterPass(4)", f"AfterNCalls({rng.choice('ABCD')}, 2)"]))


def test_the_pages_warnings_are_checked_against_these_runs(tmp_path):
    models = {name: model(CHAIN, *case) for name, case in CASES.items()}
    models |= {name: model([], *case) for name, case in APART.items()}
    models |= {name: nested(*case) for name, case in NESTED.items()}
    models |= {f"by chance {seed}": at_random(seed) for seed in range(int(os.environ.get("PNV_CASES_FROM", 0)), int(os.environ.get("PNV_CASES", 20)))}
    now = tried(models, tmp_path, timeout=2400)
    wrong = [name for name, c in now.items() if c["refused"] and not c["firstNeverEnds"]]
    assert not wrong, f"refused, and they finish: {wrong}"
    assert sum(1 for c in now.values() if c["refused"]) > 15
    # Of three trials: a refused one says which never ends, and one did, by then, in both orders.
    wrong = [name for name, c in now.items() if c["refusedOf3"] and (c["endless"] is None or c["endless"] > c["refusedOf3"]["trial"])]
    assert not wrong, f"refused for three trials, and they finish: {wrong}"
    assert sum(1 for c in now.values() if c["refusedOf3"] and c["refusedOf3"]["trial"] > 0) >= 5
    print(f"{len(now)} models, {sum(1 for c in now.values() if c['refused'])} refused, "
          f"{sum(1 for c in now.values() if c['refusedOf3'] and c['refusedOf3']['trial'])} more for three trials")
    if os.environ.get("PNV_WRITE_CASES"):
        target = Path(os.environ["PNV_WRITE_CASES"]) if len(os.environ["PNV_WRITE_CASES"]) > 1 else FILE
        target.write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v)}" for k, v in now.items()) + "\n}\n")
        return
    assert json.loads(FILE.read_text()) == now
