"""Add learning to a pathway, or take it away, in the model's code (#657).

In PsyNeuLink, learning mechanisms are not placed one by one: a call such as
``comp.add_backpropagation_learning_pathway(pathway=[a, b, c])`` builds the
TARGET mechanism, the comparator, the learning mechanisms and the learning
projections for you. So "Add learning to this pathway…" writes that call, and
"Remove learning from this pathway" takes it out again. Both are structural
changes (``apply_structural_change``): one write, so one Undo.

The learning types and what PsyNeuLink (0.20.2) accepts for each:

* **backpropagation** — ``add_backpropagation_learning_pathway``: two or more
  nodes; the last one is the output whose target is learned.
* **reinforcement** — ``add_reinforcement_learning_pathway``: exactly two
  nodes ("Only single-layer learning is supported"); the output should have
  one active element, for example ``SoftMax(output=PROB)``.
* **td** — ``add_td_learning_pathway``: exactly two nodes, as reinforcement.
* **hebbian** — there is no Hebbian pathway call. A
  ``RecurrentTransferMechanism`` (or a class built on it) learns its own
  recurrent weights when constructed with ``enable_learning=True``, so that is
  what is written, on the one selected node.
* **kohonen** — likewise ``enable_learning=True`` on a ``KohonenMechanism``.

An ``AutodiffComposition`` has learning built in; nothing is written for one.
"""

from __future__ import annotations

import ast
import re

PATHWAY_METHODS = {
    "backpropagation": "add_backpropagation_learning_pathway",
    "reinforcement": "add_reinforcement_learning_pathway",
    "td": "add_td_learning_pathway",
}
# Learning PsyNeuLink builds from a mechanism's own ``enable_learning=True``.
ENABLE_LEARNING_TYPES = ("hebbian", "kohonen")
# Every Composition method that adds a learning pathway, for listing and
# removing (``add_linear_learning_pathway`` is the general form the others
# call; a model may use it directly).
_LEARNING_METHODS = {
    "add_backpropagation_learning_pathway": "backpropagation",
    "add_reinforcement_learning_pathway": "reinforcement",
    "add_td_learning_pathway": "td",
    "add_linear_learning_pathway": "linear",
}
# How many nodes each pathway type takes: (fewest, most or None).
NODE_COUNTS = {"backpropagation": (2, None), "reinforcement": (2, 2), "td": (2, 2)}

_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _parse(source: str) -> ast.Module:
    try:
        return ast.parse(source)
    except SyntaxError as e:
        raise ValueError(
            f"The model's code doesn't parse (line {e.lineno}), so learning can't be "
            "added or removed. Fix the code first."
        ) from e


def _comp_call(stmt: ast.stmt, comp_var: str | None = None):
    """``(comp, method, call)`` for ``comp.<method>(...)``, bare or assigned."""
    value = stmt.value if isinstance(stmt, (ast.Expr, ast.Assign, ast.AnnAssign)) else None
    if (
        isinstance(value, ast.Call)
        and isinstance(value.func, ast.Attribute)
        and isinstance(value.func.value, ast.Name)
        and (comp_var is None or value.func.value.id == comp_var)
    ):
        return value.func.value.id, value.func.attr, value
    return None


def _bound_lists(tree: ast.Module) -> dict[str, set[str]]:
    """Top-level names bound to an expression, mapped to the names inside it,
    so ``pathway = [a, b]`` stands for ``a`` and ``b``."""
    bound: dict[str, set[str]] = {}
    for stmt in tree.body:
        if isinstance(stmt, ast.Assign):
            names = {n.id for n in ast.walk(stmt.value) if isinstance(n, ast.Name)}
            for target in stmt.targets:
                if isinstance(target, ast.Name):
                    bound[target.id] = names
    return bound


def _mentioned(node: ast.AST, bound: dict[str, set[str]]) -> set[str]:
    seen: set[str] = set()
    todo = [n.id for n in ast.walk(node) if isinstance(n, ast.Name)]
    while todo:
        name = todo.pop()
        if name not in seen:
            seen.add(name)
            todo.extend(bound.get(name, ()))
    return seen


def _pathway_arg(call: ast.Call) -> ast.expr | None:
    for kw in call.keywords:
        if kw.arg == "pathway":
            return kw.value
    return call.args[0] if call.args else None


def _pathway_names(arg: ast.expr | None, tree: ast.Module) -> list[str]:
    """The names in a pathway argument, in order: ``[a, w, b]`` → a, w, b. A
    name bound at the top level to such a list is followed once."""
    if isinstance(arg, ast.Name):
        for stmt in tree.body:
            if (
                isinstance(stmt, ast.Assign)
                and any(isinstance(t, ast.Name) and t.id == arg.id for t in stmt.targets)
                and isinstance(stmt.value, (ast.List, ast.Tuple))
            ):
                arg = stmt.value
    if isinstance(arg, (ast.List, ast.Tuple)):
        return [e.id for e in arg.elts if isinstance(e, ast.Name)]
    return []


def _number(node: ast.expr | None):
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        inner = _number(node.operand)
        return -inner if inner is not None else None
    return None


def _composition_ctor(tree: ast.Module, comp_var: str) -> ast.Call | None:
    for stmt in tree.body:
        if (
            isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == comp_var for t in stmt.targets)
            and isinstance(stmt.value, ast.Call)
        ):
            return stmt.value
    return None


def _ctor_name(call: ast.Call) -> str:
    func = call.func
    if isinstance(func, ast.Attribute):
        return func.attr
    return func.id if isinstance(func, ast.Name) else ""


def _declaration(tree: ast.Module, var: str) -> ast.Assign | None:
    """The top-level ``var = Something(...)`` statement."""
    for stmt in tree.body:
        if (
            isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == var for t in stmt.targets)
            and isinstance(stmt.value, ast.Call)
        ):
            return stmt
    return None


def _enable_learning_kw(call: ast.Call) -> ast.keyword | None:
    return next((kw for kw in call.keywords if kw.arg == "enable_learning"), None)


def list_learning(source: str) -> dict:
    """The learning this model's code adds, for the menus and the Inspector.

    ``calls``: each top-level learning-pathway call, with its composition, its
    type, the names along its pathway (nodes and any projections), its lines
    and its learning rate when written as a number. ``enabledNodes``: each
    mechanism constructed with ``enable_learning=True``. Code that doesn't
    parse lists nothing.
    """
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return {"calls": [], "enabledNodes": []}
    calls = []
    enabled = []
    for stmt in tree.body:
        found = _comp_call(stmt)
        if found and found[1] in _LEARNING_METHODS:
            comp, method, call = found
            rate = next((kw.value for kw in call.keywords if kw.arg == "learning_rate"), None)
            calls.append({
                "composition": comp,
                "method": method,
                "kind": _LEARNING_METHODS[method],
                "names": _pathway_names(_pathway_arg(call), tree),
                "line": stmt.lineno,
                "endLine": stmt.end_lineno or stmt.lineno,
                "learningRate": _number(rate),
            })
        if isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Call):
            kw = _enable_learning_kw(stmt.value)
            if kw is not None and isinstance(kw.value, ast.Constant) and kw.value.value is True:
                for target in stmt.targets:
                    if isinstance(target, ast.Name):
                        enabled.append({
                            "varName": target.id,
                            "type": _ctor_name(stmt.value),
                            "line": stmt.lineno,
                        })
    return {"calls": calls, "enabledNodes": enabled}


def _check_names(names: list[str], what: str) -> None:
    for name in names:
        if not isinstance(name, str) or not _IDENT.match(name):
            raise ValueError(f"'{name}' is not a valid {what} name.")


def _learning_rate_text(value) -> str | None:
    if value is None or value == "":
        return None
    try:
        rate = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"The learning rate must be a number, not '{value}'.") from None
    if not rate > 0 or rate != rate or rate == float("inf"):
        raise ValueError("The learning rate must be a positive number.")
    return repr(int(rate)) if rate.is_integer() and abs(rate) < 1e15 else repr(rate)


def _set_enable_learning(source: str, tree: ast.Module, var: str, on: bool) -> str:
    """Write (or take out) ``enable_learning=True`` in ``var``'s constructor."""
    from app.services.file_writer import _remove_direct_param, _replace_direct_param

    decl = _declaration(tree, var)
    if decl is None:
        raise ValueError(
            f"Couldn't find where '{var}' is made in the code. Learning can be turned on "
            f"only for a node assigned to a variable, like `{var} = pnl.RecurrentTransferMechanism(...)`."
        )
    lines = source.splitlines()
    start, end = decl.lineno - 1, (decl.end_lineno or decl.lineno) - 1
    block = "\n".join(lines[start : end + 1])
    updated = _replace_direct_param(block, "enable_learning", "True") if on else _remove_direct_param(block, "enable_learning")
    if updated == block:
        if on:
            raise ValueError(f"'{var}' already learns (enable_learning=True).")
        raise ValueError(f"'{var}' doesn't have enable_learning in its code to remove.")
    return "\n".join(lines[:start] + updated.splitlines() + lines[end + 1 :])


def _declared_projection(tree: ast.Module, sender: str, receiver: str, nodes: set[str]) -> str | None:
    """The variable of a projection the code declares from ``sender`` to
    ``receiver``: one written between them in a pathway list
    (``[a, a_to_b, b]``), or one built with ``sender=a`` and ``receiver=b``."""
    for node in ast.walk(tree):
        if isinstance(node, (ast.List, ast.Tuple)):
            elts = node.elts
            for x, p, y in zip(elts, elts[1:], elts[2:]):
                if (
                    isinstance(x, ast.Name) and x.id == sender
                    and isinstance(y, ast.Name) and y.id == receiver
                    and isinstance(p, ast.Name) and p.id not in nodes
                ):
                    return p.id
    for stmt in tree.body:
        if not (isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Call)):
            continue
        if not _ctor_name(stmt.value).endswith("Projection"):
            continue
        kws = {kw.arg: kw.value for kw in stmt.value.keywords}
        if "sender" in kws and "receiver" in kws:
            ends = (_mentioned(kws["sender"], {}), _mentioned(kws["receiver"], {}))
            if sender in ends[0] and receiver in ends[1]:
                target = stmt.targets[0]
                if isinstance(target, ast.Name):
                    return target.id
    return None


def add_learning_pathway(source: str, changes: dict) -> str:
    """Write PsyNeuLink's own learning call for a pathway (#657).

    ``changes``: ``composition`` (its variable), ``learning_type`` (one of
    ``PATHWAY_METHODS`` or ``ENABLE_LEARNING_TYPES``), ``pathway`` (the node
    variables in order; one node for Hebbian and Kohonen) and an optional
    ``learning_rate``. The call goes after whatever adds the pathway's nodes to
    the composition, so they exist when it runs.
    """
    from app.services.file_writer import _after_endpoints_added, _append_to_composition, _last_definition_line

    kind = changes.get("learning_type")
    pathway = list(changes.get("pathway") or [])
    _check_names(pathway, "node")
    tree = _parse(source)

    if kind in ENABLE_LEARNING_TYPES:
        if len(pathway) != 1:
            raise ValueError(f"{kind.capitalize()} learning is turned on for one node at a time.")
        return _set_enable_learning(source, tree, pathway[0], True)

    method = PATHWAY_METHODS.get(kind)
    if method is None:
        raise ValueError(f"Unknown learning type: {kind}")
    comp = changes.get("composition")
    _check_names([comp], "composition")
    fewest, most = NODE_COUNTS[kind]
    if len(pathway) < fewest or (most is not None and len(pathway) > most):
        size = f"exactly {fewest}" if fewest == most else f"at least {fewest}"
        raise ValueError(
            f"{kind.capitalize() if kind != 'td' else 'TD'} learning takes a pathway of {size} nodes; "
            f"this one has {len(pathway)}."
        )
    if len(set(pathway)) != len(pathway):
        raise ValueError("A node appears twice in the pathway.")

    ctor = _composition_ctor(tree, comp)
    if ctor is None:
        raise ValueError(f"Couldn't find where the composition '{comp}' is made in the code.")
    if _ctor_name(ctor).endswith("AutodiffComposition"):
        raise ValueError(
            f"'{comp}' is an AutodiffComposition: learning is built in. Train it from the Learn tab."
        )
    if _last_definition_line(source, pathway) is None:
        missing = [n for n in pathway if not any(
            isinstance(s, ast.Assign) and any(isinstance(t, ast.Name) and t.id == n for t in s.targets)
            for s in tree.body
        )]
        raise ValueError("Couldn't find where these nodes are made in the code: " + ", ".join(missing))

    existing = list_learning(source)["calls"]
    for call in existing:
        if call["composition"] == comp and [n for n in call["names"] if n in pathway] == pathway:
            raise ValueError(
                f"This pathway already learns (line {call['line']}: {call['method']}). "
                "Remove that learning first to change it."
            )

    # Name the projection between each pair when the code declares one:
    # PsyNeuLink then trains that projection (a TD or reinforcement pathway
    # refuses to make a second one beside it).
    written = [pathway[0]]
    for a, b in zip(pathway, pathway[1:]):
        proj = _declared_projection(tree, a, b, set(pathway))
        written += [proj, b] if proj else [b]
    args = f"pathway=[{', '.join(written)}]"
    rate = _learning_rate_text(changes.get("learning_rate"))
    if rate is not None:
        args += f", learning_rate={rate}"
    statement = f"{comp}.{method}({args})"

    after = _after_endpoints_added(source, comp, pathway)
    if after is None:
        return _append_to_composition(source, comp, statement, endpoints=pathway)
    # Never above a node's own definition, wherever the composition adds it.
    after = max(after, _last_definition_line(source, pathway) or 0)
    lines = source.splitlines()
    lines.insert(after, statement)
    return "\n".join(lines) + ("\n" if source.endswith("\n") else "")


def _used_elsewhere(tree: ast.Module, name: str, stmt: ast.stmt) -> bool:
    for other in tree.body:
        if other is stmt:
            continue
        for node in ast.walk(other):
            if isinstance(node, ast.Name) and node.id == name and isinstance(node.ctx, ast.Load):
                return True
    return False


def _added_elsewhere(tree: ast.Module, comp: str, stmt: ast.stmt, bound) -> set[str]:
    """Names some other statement adds to ``comp`` (or its constructor's
    ``pathways=``/``nodes=``)."""
    names: set[str] = set()
    ctor = _composition_ctor(tree, comp)
    if ctor is not None:
        for kw in ctor.keywords:
            if kw.arg in ("pathways", "nodes"):
                names |= _mentioned(kw.value, bound)
        for arg in ctor.args:
            names |= _mentioned(arg, bound)
    for other in tree.body:
        if other is stmt:
            continue
        found = _comp_call(other, comp)
        if found and (found[1] in ("add_node", "add_nodes", "add_projection", "add_projections")
                      or (found[1].startswith("add_") and "pathway" in found[1])):
            names |= _mentioned(found[2], bound)
    return names


def remove_learning_pathway(source: str, changes: dict) -> str:
    """Take learning out of the code (#657): the inverse of
    ``add_learning_pathway``.

    ``changes``: ``lines`` (the first line of each learning call to remove, as
    ``list_learning`` gives them) and/or ``nodes`` (variables whose
    ``enable_learning=True`` comes out).

    A call that is the only thing adding its pathway's nodes (or projections)
    to the composition, or whose returned pathway the code uses later, becomes
    ``add_linear_processing_pathway`` with the same pathway: the nodes stay,
    the learning goes. Otherwise the call is deleted.
    """
    tree = _parse(source)
    lines_wanted = {int(n) for n in (changes.get("lines") or [])}
    nodes = list(changes.get("nodes") or [])
    _check_names(nodes, "node")
    if not lines_wanted and not nodes:
        raise ValueError("Nothing was named to remove learning from.")

    bound = _bound_lists(tree)
    targets = []
    for stmt in tree.body:
        if stmt.lineno not in lines_wanted:
            continue
        found = _comp_call(stmt)
        if not found or found[1] not in _LEARNING_METHODS:
            raise ValueError(f"Line {stmt.lineno} isn't a learning-pathway call any more; reload the model.")
        targets.append((stmt, found))
    if len(targets) != len(lines_wanted):
        raise ValueError("A learning call to remove wasn't found where expected; reload the model.")

    lines = source.splitlines()
    # Bottom-up, so earlier line numbers stay put.
    for stmt, (comp, _method, call) in sorted(targets, key=lambda t: -t[0].lineno):
        start, end = stmt.lineno - 1, (stmt.end_lineno or stmt.lineno) - 1
        assigned = [
            t.id for t in getattr(stmt, "targets", []) if isinstance(t, ast.Name)
        ]
        pathway = _pathway_arg(call)
        in_path = _mentioned(pathway, bound) if pathway is not None else set()
        elsewhere = _added_elsewhere(tree, comp, stmt, bound)
        keep = any(_used_elsewhere(tree, n, stmt) for n in assigned) or not in_path <= elsewhere
        if not keep:
            del lines[start : end + 1]
            # Don't leave a run of blank lines where it was.
            if 0 < start < len(lines) and not lines[start].strip() and not lines[start - 1].strip():
                del lines[start]
            continue
        pieces = []
        if pathway is not None:
            pieces.append(f"pathway={ast.get_source_segment(source, pathway)}")
        for kw in call.keywords:
            if kw.arg == "name":
                pieces.append(f"name={ast.get_source_segment(source, kw.value)}")
        prefix = lines[start][: stmt.col_offset]
        if assigned:
            prefix += " = ".join(assigned) + " = "
        replacement = f"{prefix}{comp}.add_linear_processing_pathway({', '.join(pieces)})"
        lines[start : end + 1] = [replacement]

    out = "\n".join(lines) + ("\n" if source.endswith("\n") else "")
    for var in nodes:
        out = _set_enable_learning(out, _parse(out), var, False)
    return out
