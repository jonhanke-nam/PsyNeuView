"""Write, replace and remove a composition's controller in the model file (#658).

The code written is PsyNeuLink's own:

    comp_controller = pnl.OptimizationControlMechanism(
        name='comp_controller',
        agent_rep=comp,
        monitor_for_control=[decision.output_ports['PROBABILITY_UPPER_THRESHOLD']],
        control_signals=[
            pnl.ControlSignal(modulates=('threshold', decision), allocation_samples=[0.5, 1.0, 2.0]),
        ],
        function=pnl.GridSearch(direction=pnl.MAXIMIZE),
    )
    comp.add_controller(comp_controller)

It goes after whatever adds the nodes it names to the composition, since
``add_controller`` needs them there. Replacing a controller ("Edit
controller…") takes the old one out and writes the new one in the same
write, so one Undo restores the old one.
"""

from __future__ import annotations

import ast
import math
import re

_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
# Port and parameter names are written as quoted strings; PsyNeuLink's names
# include spaces and dashes (``PROBABILITY_UPPER_THRESHOLD``, ``InputPort-0``,
# ``OUTPUT RESULT``), but never quotes, backslashes or line breaks.
_NAME_RE = re.compile(r"^[^'\"\\\n\r]{1,200}$")

OBJECTIVES = ("default", "sum", "ratio")
DIRECTIONS = ("maximize", "minimize")
SEARCHES = ("grid",)
# A grid search tries every combination; past this many the run would take
# far longer than anyone means to wait, so the dialog and the writer refuse it.
MAX_COMBINATIONS = 10_000

_COMMENT = "# Controller (added in PsyNeuView)"


def _pnl_prefix(source: str) -> str:
    """How this file spells PsyNeuLink: ``pnl.``, ``psyneulink.``, or nothing
    under ``from psyneulink import *``."""
    m = re.search(r"^import\s+psyneulink\s+as\s+(\w+)\s*$", source, re.M)
    if m:
        return f"{m.group(1)}."
    if re.search(r"^import\s+psyneulink\s*$", source, re.M):
        return "psyneulink."
    if re.search(r"^from\s+psyneulink\s+import\s+\*", source, re.M):
        return ""
    return "pnl."


def _ident(value, what: str) -> str:
    if not isinstance(value, str) or not _IDENT_RE.match(value):
        raise ValueError(f"{what} must be a Python variable name, not {value!r}")
    return value


def _name(value, what: str) -> str:
    if not isinstance(value, str) or not _NAME_RE.match(value):
        raise ValueError(f"{what} {value!r} isn't a name PsyNeuView can write")
    return value


def _number(value, what: str) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{what} must be a number, not {value!r}") from None
    if not math.isfinite(number):
        raise ValueError(f"{what} must be a finite number")
    return number


def _fmt(number: float) -> str:
    return repr(float(number))


def _top_level_names(tree: ast.Module) -> set[str]:
    names = set()
    for stmt in tree.body:
        targets = stmt.targets if isinstance(stmt, ast.Assign) else (
            [stmt.target] if isinstance(stmt, (ast.AnnAssign, ast.AugAssign)) else []
        )
        for target in targets:
            for node in ast.walk(target):
                if isinstance(node, ast.Name):
                    names.add(node.id)
    return names


def _samples_code(signal: dict, prefix: str) -> tuple[str, int]:
    """``allocation_samples=`` for one control signal, and how many values it
    tries."""
    if signal.get("range") is not None:
        rng = signal["range"]
        start = _number(rng.get("start"), "The range's start")
        stop = _number(rng.get("stop"), "The range's end")
        step = _number(rng.get("step"), "The range's step")
        if step <= 0:
            raise ValueError("The range's step must be more than 0")
        if stop < start:
            raise ValueError("The range's end must not be below its start")
        count = int(math.floor((stop - start) / step + 1e-9)) + 1
        return f"{prefix}SampleSpec(start={_fmt(start)}, stop={_fmt(stop)}, step={_fmt(step)})", count
    values = signal.get("values")
    if not isinstance(values, list) or not values:
        raise ValueError(
            f"Give the values to try for {signal.get('parameter')} on {signal.get('node')}, or a range"
        )
    numbers = [_number(v, "Each value to try") for v in values]
    return "[" + ", ".join(_fmt(n) for n in numbers) + "]", len(numbers)


def controller_code(comp_var: str, var_name: str, spec: dict, prefix: str = "pnl.") -> str:
    """The declaration and ``add_controller`` call for ``spec`` (see
    :func:`set_controller`)."""
    monitor = spec.get("monitor") or []
    signals = spec.get("control_signals") or []
    objective = spec.get("objective", "default")
    direction = spec.get("direction", "maximize")
    search = spec.get("search", "grid")
    if not monitor:
        raise ValueError("Choose at least one output for the controller to monitor")
    if not signals:
        raise ValueError("Choose at least one parameter for the controller to control")
    if objective not in OBJECTIVES:
        raise ValueError(f"Unknown objective: {objective}")
    if direction not in DIRECTIONS:
        raise ValueError(f"Unknown direction: {direction}")
    if search not in SEARCHES:
        raise ValueError(f"Unknown search: {search}")
    if objective == "ratio" and len(monitor) != 2:
        raise ValueError("A reward rate divides one monitored output by another: choose exactly two")

    monitored = []
    for m in monitor:
        node = _ident(m.get("node"), "A monitored node")
        port = m.get("port")
        monitored.append(f"{node}.output_ports['{_name(port, 'Output port')}']" if port else node)
    monitor_list = "[" + ", ".join(monitored) + "]"

    signal_lines = []
    combinations = 1
    for s in signals:
        node = _ident(s.get("node"), "A controlled node")
        param = _name(s.get("parameter"), "Parameter")
        samples, count = _samples_code(s, prefix)
        combinations *= count
        signal_lines.append(
            f"        {prefix}ControlSignal(modulates=('{param}', {node}), allocation_samples={samples}),"
        )
    if combinations > MAX_COMBINATIONS:
        raise ValueError(
            f"That's {combinations:,} combinations of values to try on every trial; "
            f"choose fewer values (at most {MAX_COMBINATIONS:,} combinations)"
        )

    if objective == "default":
        objective_line = f"    monitor_for_control={monitor_list},"
    elif objective == "sum":
        function = (
            f"{prefix}Reduce(operation={prefix}SUM)" if len(monitored) == 1
            else f"{prefix}LinearCombination(operation={prefix}SUM)"
        )
        objective_line = (
            f"    objective_mechanism={prefix}ObjectiveMechanism(monitor={monitor_list}, function={function}),"
        )
    else:  # ratio: the first divided by the second
        objective_line = (
            f"    objective_mechanism={prefix}ObjectiveMechanism(monitor={monitor_list}, "
            f"function={prefix}LinearCombination(operation={prefix}PRODUCT, exponents=[[1], [-1]])),"
        )

    return "\n".join([
        _COMMENT,
        f"{var_name} = {prefix}OptimizationControlMechanism(",
        f"    name='{var_name}',",
        f"    agent_rep={comp_var},",
        objective_line,
        "    control_signals=[",
        *signal_lines,
        "    ],",
        f"    function={prefix}GridSearch(direction={prefix}{direction.upper()}),",
        ")",
        f"{comp_var}.add_controller({var_name})",
    ])


def _add_controller_stmts(tree: ast.Module, comp_var: str) -> list[ast.stmt]:
    found = []
    for stmt in tree.body:
        value = stmt.value if isinstance(stmt, (ast.Expr, ast.Assign)) else None
        if (
            isinstance(value, ast.Call)
            and isinstance(value.func, ast.Attribute)
            and value.func.attr == "add_controller"
            and isinstance(value.func.value, ast.Name)
            and value.func.value.id == comp_var
        ):
            found.append(stmt)
    return found


def _controller_in_constructor(tree: ast.Module, comp_var: str) -> bool:
    for stmt in tree.body:
        if (
            isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == comp_var for t in stmt.targets)
            and isinstance(stmt.value, ast.Call)
        ):
            if any(kw.arg == "controller" for kw in stmt.value.keywords):
                return True
    return False


def _remove(source: str, comp_var: str) -> tuple[str, str | None, int | None]:
    """Take ``comp_var``'s controller out of ``source``.

    Returns the new source, the controller's variable name (None when it was
    written inline in the ``add_controller`` call, or there was none) and the
    0-based line where it stood (None when there was none).
    """
    tree = ast.parse(source)
    stmts = _add_controller_stmts(tree, comp_var)
    if not stmts:
        if _controller_in_constructor(tree, comp_var):
            raise ValueError(
                f"{comp_var}'s controller is set in its constructor (controller=…). "
                f"Edit the code to change or remove it."
            )
        return source, None, None

    lines = source.splitlines()
    drop: set[int] = set()  # 0-based line indices
    var_name = None
    for stmt in stmts:
        drop.update(range(stmt.lineno - 1, stmt.end_lineno))
        arg = stmt.value.args[0] if stmt.value.args else None
        if isinstance(arg, ast.Name):
            var_name = arg.id
    if var_name is not None:
        decls = [
            s for s in tree.body
            if isinstance(s, ast.Assign)
            and len(s.targets) == 1
            and isinstance(s.targets[0], ast.Name)
            and s.targets[0].id == var_name
        ]
        # Used anywhere else (a condition on it, a log, a second composition),
        # its declaration stays; only the add_controller call goes.
        used_elsewhere = any(
            isinstance(n, ast.Name) and n.id == var_name and isinstance(n.ctx, ast.Load)
            for s in tree.body if s not in stmts and s not in decls
            for n in ast.walk(s)
        )
        if len(decls) == 1 and not used_elsewhere:
            drop.update(range(decls[0].lineno - 1, decls[0].end_lineno))
    first = min(drop)
    # The comment this writer puts above a controller goes with it.
    for i in sorted(drop):
        if i > 0 and lines[i - 1].strip() == _COMMENT:
            drop.add(i - 1)
            first = min(first, i - 1)
    # And the blank line this writer puts before it, when the block it leaves
    # would otherwise be two blank lines.
    last = max(drop)
    if (
        first > 0 and not lines[first - 1].strip()
        and (last + 1 >= len(lines) or not lines[last + 1].strip())
    ):
        drop.add(first - 1)
    kept = [line for i, line in enumerate(lines) if i not in drop]
    return "\n".join(kept) + ("\n" if source.endswith("\n") else ""), var_name, first


def remove_controller(source: str, changes: dict) -> str:
    comp_var = _ident(changes.get("composition"), "The composition")
    new_source, _, where = _remove(source, comp_var)
    if where is None:
        raise ValueError(f"{comp_var} has no controller added with add_controller to remove")
    return new_source


def set_controller(source: str, changes: dict) -> str:
    """Add ``composition``'s controller, replacing the one it has.

    ``changes``:
        composition: the composition's variable name;
        var_name: the controller's variable name (default: the old
            controller's, else ``<composition>_controller``);
        monitor: ``[{node, port?}]``, node variable names and output port names;
        control_signals: ``[{node, parameter, values: [..]} | {node, parameter,
            range: {start, stop, step}}]``;
        objective: "default" (PsyNeuLink's: the monitored value itself),
            "sum", or "ratio" (the first monitored value divided by the second);
        direction: "maximize" or "minimize";
        search: "grid".
    """
    comp_var = _ident(changes.get("composition"), "The composition")
    tree = ast.parse(source)
    defined = _top_level_names(tree)
    if comp_var not in defined:
        raise ValueError(f"Couldn't find the composition {comp_var} in the file")
    for part in (changes.get("monitor") or []) + (changes.get("control_signals") or []):
        node = part.get("node")
        if isinstance(node, str) and node not in defined:
            raise ValueError(
                f"{node} isn't a variable at the top of the file, so the controller can't name it. "
                f"Give it a variable (node = pnl.…) first."
            )

    source, old_var, _ = _remove(source, comp_var)
    var_name = changes.get("var_name") or old_var or f"{comp_var}_controller"
    var_name = _ident(var_name, "The controller's name")
    if var_name in _top_level_names(ast.parse(source)) and var_name != old_var:
        raise ValueError(f"The name {var_name} is already used in the file; choose another")

    code = controller_code(comp_var, var_name, changes, _pnl_prefix(source))

    from app.services.file_writer import _after_endpoints_added

    nodes = sorted({
        p["node"] for p in (changes.get("monitor") or []) + (changes.get("control_signals") or [])
    })
    after = _after_endpoints_added(source, comp_var, nodes)
    lines = source.splitlines()
    if after is None:
        raise ValueError(
            f"Couldn't find where {comp_var} is built at the top of the file, so there's nowhere to add its controller"
        )
    lines[after:after] = ["", *code.splitlines()]
    return "\n".join(lines) + ("\n" if source.endswith("\n") else "")


# The notice PsyNeuLink's GridSearch gives on its first evaluation when it was
# made without an objective_function and aggregation_function
# (optimizationfunctions.py, OptimizationFunction._evaluate). Inside an
# OptimizationControlMechanism those are the controller's to supply, and it
# does: PsyNeuLink's own examples write the search the same way and give the
# same notice (OptimizationControlMechanism's docstring, ``function=GridSearch``;
# Scripts/Examples/"EVC OCM.py", "EVC-Gratton Composition.py" and
# StabilityFlexibility.py, ``function=pnl.GridSearch()``). It can't
# be avoided in the code written: even ``function=pnl.GridSearch`` (the class)
# gives it, and naming objective_function by hand would mean writing a value
# PsyNeuLink then replaces. So it is dropped from the Run panel's warnings,
# for controllers this writer wrote only (#658).
_HARMLESS_GRIDSEARCH = (
    "The following arg(s) were not specified for {}: objective_function, aggregation_function "
    "-- using default(s)"
)


def dialog_written_controllers(source: str) -> set[str]:
    """The PsyNeuLink names of the controllers this writer wrote into ``source``."""
    pattern = re.compile(
        r"^" + re.escape(_COMMENT) + r"\n\w+ = (?:\w+\.)*OptimizationControlMechanism\(\n    name='([^']+)',",
        re.M,
    )
    return set(pattern.findall(source))


def drop_known_harmless_warnings(captured: list[dict], search: dict | None, source: str) -> list[dict]:
    """``captured`` without GridSearch's known-harmless notice, when the run's
    controller is one this writer wrote; unchanged otherwise."""
    if not search or not captured or search.get("controller") not in dialog_written_controllers(source):
        return captured
    harmless = _HARMLESS_GRIDSEARCH.format(search.get("function", ""))
    return [w for w in captured if w.get("message") != harmless]
