"""Where a model's code sets its schedule (#770).

Finds the statements by parsing the code, never by matching lines, so a
condition written over several lines, inside a function or under another name
for the scheduler is found whole. The reader uses it to say which line a
condition is on and whether PsyNeuView can change it there; the writer uses it
to change exactly that statement.
"""

from __future__ import annotations

import ast
from dataclasses import dataclass, field


@dataclass
class Found:
    """One statement about a composition's schedule."""

    kind: str  # "condition" | "stops" | "mode"
    comp: str  # the composition's variable
    stmt: ast.stmt
    block: list[ast.stmt]
    loop: bool  # runs more than once, or might not run: not one condition per line
    owner: ast.expr | None = None
    value: ast.expr | None = None
    whole: bool = True  # False: part of a larger statement, or sets only one entry

    @property
    def line(self) -> int:
        return self.stmt.lineno

    @property
    def owner_var(self) -> str | None:
        return self.owner.id if isinstance(self.owner, ast.Name) else None

    @property
    def type(self) -> str | None:
        """The condition class the code names, e.g. ``EveryNCalls``."""
        return class_name(self.value)


@dataclass
class Scheduling:
    tree: ast.Module | None
    found: list[Found] = field(default_factory=list)

    def of(self, kind: str, comp: str | None = None) -> list[Found]:
        return [f for f in self.found if f.kind == kind and (comp is None or f.comp == comp)]


def usable_functions(tree: ast.Module | None, block: list[ast.stmt] | None = None) -> dict[str, ast.FunctionDef]:
    """The code's own functions a condition can ask (``While``), by name: they
    give an answer, take what a condition can give them, and aren't called by
    the code itself, as one that builds the model is."""
    if tree is None:
        return {}
    out = {}
    for s in [*tree.body, *(block or [])]:
        if isinstance(s, ast.FunctionDef) and not s.decorator_list and asked_for(s) is not None and _answers(s):
            out[s.name] = s
    called = {
        n.func.id for s in [*tree.body, *(block or [])] if not isinstance(s, (ast.FunctionDef, ast.ClassDef))
        for n in ast.walk(s) if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
    }
    return {k: v for k, v in out.items() if k not in called}


def block_building(tree: ast.Module, comp: str) -> list[ast.stmt] | None:
    """The statements among which ``comp`` is made: the file's, or a function's."""
    return next((b for b in _blocks(tree.body) if any(comp in names_given(s) for s in b)), None)


def _blocks(body: list[ast.stmt]):
    yield body
    for stmt in body:
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.With)):
            yield from _blocks(stmt.body)


def names_given(stmt: ast.stmt) -> set[str]:
    """The names a statement sets, a function's own among them."""
    if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return {stmt.name}
    targets = stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target] if isinstance(stmt, ast.AnnAssign) else []
    return {n.id for t in targets for n in ast.walk(t) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}


# What PsyNeuLink passes by itself, by name, to a function that takes it.
_PASSED = ("context", "execution_id", "scheduler")


def asked_for(fn: ast.FunctionDef) -> list[str] | None:
    """The arguments the condition has to give it, in order; None if it can't."""
    a = fn.args
    placed = [*a.posonlyargs, *a.args]
    needed = placed[: len(placed) - len(a.defaults)]
    names = [x.arg for x in needed if x.arg not in _PASSED]
    if a.posonlyargs or any(d is None and x.arg not in _PASSED for x, d in zip(a.kwonlyargs, a.kw_defaults)):
        return None
    # Given in place, so one PsyNeuLink passes by name can't come before them.
    return names if names == [x.arg for x in placed[: len(names)]] else None


def _answers(fn: ast.FunctionDef) -> bool:
    """It returns something, and isn't a generator."""
    answers, todo = False, list(fn.body)
    while todo:
        n = todo.pop()
        if isinstance(n, (ast.Yield, ast.YieldFrom)):
            return False
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        answers = answers or isinstance(n, ast.Return) and n.value is not None
        todo += ast.iter_child_nodes(n)
    return answers


def class_name(node: ast.expr | None) -> str | None:
    func = node.func if isinstance(node, ast.Call) else None
    if isinstance(func, ast.Attribute):
        return func.attr
    return func.id if isinstance(func, ast.Name) else None


def _scheduler_of(node: ast.expr, aliases: dict[str, str]) -> str | None:
    """The composition whose scheduler ``node`` is: ``comp.scheduler``, or a name given to it."""
    if isinstance(node, ast.Attribute) and node.attr == "scheduler" and isinstance(node.value, ast.Name):
        return node.value.id
    return aliases.get(node.id) if isinstance(node, ast.Name) else None


def find_scheduling(source: str) -> Scheduling:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return Scheduling(None)
    result = Scheduling(tree)
    _walk(tree.body, {}, False, result.found)
    return result


def _walk(block: list[ast.stmt], aliases: dict[str, str], loop: bool, found: list[Found]) -> None:
    for stmt in block:
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
            _walk(stmt.body, dict(aliases), loop, found)
        elif isinstance(stmt, ast.With):
            _walk(stmt.body, aliases, loop, found)
        elif isinstance(stmt, (ast.For, ast.While, ast.If, ast.Try)):
            for name in ("body", "orelse", "finalbody"):
                _walk(getattr(stmt, name, []) or [], aliases, True, found)
            for handler in getattr(stmt, "handlers", []) or []:
                _walk(handler.body, aliases, True, found)
        elif isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Call):
            _condition(stmt, stmt.value, block, aliases, loop, found)
        elif isinstance(stmt, ast.Assign) and len(stmt.targets) == 1:
            _assignment(stmt, stmt.targets[0], block, aliases, loop, found)


def _condition(stmt, call, block, aliases, loop, found) -> None:
    func = call.func
    if not (isinstance(func, ast.Attribute) and func.attr == "add_condition"):
        return
    comp = _scheduler_of(func.value, aliases)
    given = dict(zip(("owner", "condition"), call.args)) | {k.arg: k.value for k in call.keywords if k.arg}
    if comp and "owner" in given and "condition" in given:
        found.append(Found("condition", comp, stmt, block, loop, given["owner"], given["condition"]))


def _assignment(stmt, target, block, aliases, loop, found) -> None:
    value = stmt.value
    if isinstance(target, ast.Name):
        comp = _scheduler_of(value, aliases)
        if comp:
            aliases[target.id] = comp
        elif isinstance(value, ast.Call):
            for kw in value.keywords:
                if kw.arg == "termination_processing":
                    found.append(Found("stops", target.id, stmt, block, loop, value=kw.value, whole=False))
        return
    whole = True
    if isinstance(target, ast.Subscript):
        target, whole = target.value, False
    if not isinstance(target, ast.Attribute):
        return
    if target.attr == "termination_processing" and isinstance(target.value, ast.Name):
        found.append(Found("stops", target.value.id, stmt, block, loop, value=value, whole=whole))
        return
    comp = _scheduler_of(target.value, aliases)
    if comp and target.attr == "termination_conds":
        found.append(Found("stops", comp, stmt, block, loop, value=value, whole=whole))
    elif comp and target.attr == "mode" and whole:
        found.append(Found("mode", comp, stmt, block, loop, value=value))
