"""What a model is made of and what it computes, to hold beside another (#806).

Convert to Standard Format writes a model's file again. Before it may, the
file as it is and the file as it would be are each built, described here, and
compared (``model_compare.py``): every component's settings, how they are
connected, the scheduling conditions and stopping rules, and the results of a
short run from the same random seed.

Runs in the model worker, as the ``model_facts`` task, under the same review,
sandbox and limits as opening and running the model.
"""

from __future__ import annotations

import contextlib
import functools
import hashlib
import random
import re
import types
from typing import Any

#: The short run: this many trials, and no trial of more passes than this. A
#: model whose trial never ends by itself is stopped there.
TRIALS = 3
MAX_PASSES = 500
#: As many of its results are sent back one by one.
_NUMBERS = 5000

_SEED = 806

# Bookkeeping and state, as against settings.
_NOT_SETTINGS = frozenset({
    "value", "variable", "execution_count", "num_executions", "num_executions_before_finished", "is_finished_flag",
    "random_state", "has_initializers", "results", "simulation_results", "input_specification", "log_condition",
    # Other names for a setting that is compared under its own.
    "multiplicative_param", "additive_param",
    "seed", "parameter_dependencies", "num_trials_per_estimate", "control_allocation", "losses", "learning_results",
})
# An address, or PsyNeuLink's running number, in a piece of text.
_ADDRESS = re.compile(r" at 0x[0-9a-fA-F]+")


class _TooLong(Exception):
    """A trial of the short run went past MAX_PASSES."""


def _seed(pnl: Any) -> None:
    import sys

    import numpy as np

    random.seed(_SEED)
    np.random.seed(_SEED)
    pnl.core.globals.utilities.set_global_seed(_SEED)
    torch = sys.modules.get("torch")
    if torch is not None:
        torch.manual_seed(_SEED)


def _function_text(function: Any) -> str:
    """A Python function by what it does, not by where it is."""
    if isinstance(function, functools.partial):
        return f"partial({_function_text(function.func)}, {function.args!r}, {sorted(function.keywords)!r})"
    code = getattr(function, "__code__", None)
    if code is None:
        return getattr(function, "__qualname__", None) or type(function).__name__

    def text(c: types.CodeType) -> str:
        inner = [text(k) if isinstance(k, types.CodeType) else repr(k) for k in c.co_consts]
        return f"{c.co_code.hex()}{c.co_names}{c.co_varnames}{inner}"

    digest = hashlib.sha256(_ADDRESS.sub("", text(code)).encode()).hexdigest()[:12]
    return f"{function.__name__} ({digest})"


def _plain(value: Any, depth: int = 0) -> Any:
    """``value`` as plain data that says the same for the same model built twice."""
    import numpy as np
    import psyneulink as pnl

    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if value == value else "nan"
    if isinstance(value, pnl.Function):  # named with a running number, "Linear Function-7"
        return f"<{type(value).__name__}>"
    if isinstance(value, (pnl.Component, pnl.Composition)):
        return f"<{value.name}>"
    if type(value).__module__.startswith("torch"):
        value = value.detach().cpu().numpy() if hasattr(value, "detach") else str(value)
    if isinstance(value, np.generic):
        return _plain(value.item(), depth)
    if isinstance(value, np.ndarray) and value.dtype != object:
        if value.size > 400:
            return [list(value.shape), hashlib.sha256(value.tobytes()).hexdigest()[:16]]
        return [_plain(v, depth) for v in value.tolist()]
    if depth > 6:
        return type(value).__name__
    if isinstance(value, dict):
        return {str(_plain(k, depth + 1)): _plain(v, depth + 1) for k, v in value.items()}
    if isinstance(value, (set, frozenset)):
        return sorted(str(_plain(v, depth + 1)) for v in value)
    if isinstance(value, (list, tuple, np.ndarray)) or type(value).__name__ == "ContentAddressableList":
        return [_plain(v, depth + 1) for v in value]
    if isinstance(value, type):
        return value.__name__
    if callable(value) and (hasattr(value, "__code__") or isinstance(value, (functools.partial, types.BuiltinFunctionType))):
        return _function_text(value)
    text = _ADDRESS.sub("", str(value))
    return type(value).__name__ if text.startswith("<") else text


def _condition(condition: Any) -> str:
    """A condition in words that name its type and what it was given."""
    given = [_plain(a) for a in getattr(condition, "args", ()) or ()]
    named = {k: _plain(v) for k, v in sorted((getattr(condition, "kwargs", None) or {}).items())}
    parts = [_condition(a) if hasattr(a, "args") and hasattr(a, "owner") else str(p)
             for a, p in zip(getattr(condition, "args", ()) or (), given)]
    parts += [f"{k}={v}" for k, v in named.items()]
    func = getattr(condition, "func", None)
    if type(condition).__name__ in ("Condition", "While", "WhileNot") and func is not None:
        parts.insert(0, _function_text(func))
    return f"{type(condition).__name__}({', '.join(parts)})"


def _settings(component: Any) -> dict:
    out = {}
    for name in component.parameters.names() if hasattr(component, "parameters") else ():
        if name in _NOT_SETTINGS:
            continue
        # Some can't be read: the learning function of a mechanism that doesn't learn.
        with contextlib.suppress(Exception):
            out[name] = _plain(getattr(component.parameters, name).get())
    return out


def describe(module: Any) -> dict:
    """``{part: {setting: value}}`` for every Composition in ``module`` and all in it."""
    import psyneulink as pnl

    parts: dict[str, dict] = {}

    def add(kind: str, name: str, facts: dict) -> None:
        key, n = f"{kind} {name}", 2
        while key in parts:  # two projections between the same two components
            key, n = f"{kind} {name} ({n})", n + 1
        parts[key] = facts

    def component(kind: str, name: str, c: Any) -> None:
        facts = {"type": type(c).__name__, **_settings(c)}
        for which in ("function", "integrator_function", "learning_function"):
            try:
                f = getattr(c, which, None)
            except Exception:  # noqa: BLE001 — as in _settings
                continue
            if isinstance(f, pnl.Function):
                facts[which] = type(f).__name__
                facts.update({f"{which}: {k}": v for k, v in _settings(f).items()})
                custom = getattr(f, "custom_function", None)
                if custom is not None:
                    facts[f"{which}: code"] = _function_text(custom)
        add(kind, name, facts)

    seen: set[int] = set()

    def composition(comp: Any) -> None:
        if id(comp) in seen:
            return
        seen.add(id(comp))
        facts = {"type": type(comp).__name__, **_settings(comp)}
        facts["components"] = sorted(n.name for n in comp.nodes)
        for node in comp.nodes:
            roles = comp.get_roles_by_node(node)
            facts[f"role of {node.name}"] = sorted(r.name for r in roles)
        conditions = getattr(getattr(comp, "scheduler", None), "conditions", None)
        for owner, condition in (getattr(conditions, "conditions", None) or {}).items():
            facts[f"condition of {getattr(owner, 'name', owner)}"] = _condition(condition)
        for scale, condition in (getattr(comp, "termination_processing", None) or {}).items():
            facts[f"stopping rule for {getattr(scale, 'name', scale)}"] = _condition(condition)
        controller = getattr(comp, "controller", None)
        facts["controller"] = controller.name if controller is not None else None
        add("composition", comp.name, facts)
        nodes = list(comp.nodes) + ([controller] if controller is not None else [])
        for node in nodes:
            if isinstance(node, pnl.Composition):
                composition(node)
            elif id(node) not in seen:
                seen.add(id(node))
                component("component", node.name, node)
                for port in [*node.input_ports, *node.output_ports, *node.parameter_ports]:
                    component("port", f"{node.name}: {port.name}", port)
        for proj in comp.projections:
            if id(proj) in seen:
                continue
            seen.add(id(proj))
            sender, receiver = proj.sender, proj.receiver
            component("projection", f"{sender.owner.name} → {receiver.owner.name}: {receiver.name}", proj)

    for value in list(vars(module).values()):
        if isinstance(value, pnl.Composition):
            composition(value)
    return parts


def _outermost(module: Any) -> list:
    import psyneulink as pnl

    found = {id(v): v for v in vars(module).values() if isinstance(v, pnl.Composition)}
    inner: set[int] = set()
    waiting = list(found.values())
    while waiting:  # one made inside a function has no name in the file, but holds others
        for node in waiting.pop().nodes:
            if isinstance(node, pnl.Composition) and id(node) not in inner:
                inner.add(id(node))
                waiting.append(node)
    return [c for i, c in found.items() if i not in inner]


def short_run(module: Any) -> dict:
    """``{composition: {"results": [...]}}``, or why there are none."""
    import numpy as np
    import psyneulink as pnl

    out = {}
    for comp in _outermost(module):
        _seed(pnl)
        passes = [0]

        def a_pass() -> None:
            passes[0] += 1
            if passes[0] > MAX_PASSES:
                raise _TooLong

        def a_trial() -> None:
            passes[0] = 0

        try:
            comp._analyze_graph()
            inputs = {}
            for k, node in enumerate(comp.get_nodes_by_role(pnl.NodeRole.INPUT)):
                if isinstance(node, pnl.Composition):
                    inputs = {}
                    break
                shape = [np.asarray(v, dtype=float) for v in node.external_input_variables]
                inputs[node] = [
                    [((np.arange(v.size).reshape(v.shape) + k + 3 * t) % 5) / 4 for v in shape] for t in range(TRIALS)
                ]
            comp.run(inputs=inputs or None, num_trials=TRIALS, call_before_trial=a_trial, call_before_pass=a_pass)
            flat: list[float] = []

            def numbers(v: Any) -> None:
                if isinstance(v, (list, tuple)) or (isinstance(v, np.ndarray) and v.ndim):
                    for item in v:
                        numbers(item)
                else:
                    flat.append(float(v))

            numbers(list(comp.results))
            out[comp.name] = {"results": [x if x == x else "nan" for x in flat[:_NUMBERS]]}
            if len(flat) > _NUMBERS:  # the rest by what they come to, so a difference there shows too
                out[comp.name]["more"] = [len(flat), hashlib.sha256(np.array(flat[_NUMBERS:]).tobytes()).hexdigest()]
        except _TooLong:
            out[comp.name] = {"stopped": True}
        except Exception as e:  # noqa: BLE001 — the same trouble in both is no difference
            out[comp.name] = {"failed": _ADDRESS.sub("", f"{type(e).__name__}: {e}")[:300]}
    return out


def build(load: Any) -> Any:
    """The model, its random weights drawn from the same seed each time."""
    import psyneulink as pnl

    _seed(pnl)
    return load()


def facts(module: Any, run: bool) -> dict:
    """The worker's answer: what the model is made of, or what a short run gives."""
    if run:
        return {"runs": short_run(module)}
    problem = getattr(module, "__psyneuview_load_error__", None)
    # As a notice too, where the server looks for a run limit that stopped it.
    notices = [f"{problem.get('type')}: {problem.get('message')}"] if problem else []
    return {"parts": describe(module), "problem": problem, "notices": notices}
