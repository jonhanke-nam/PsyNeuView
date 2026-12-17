"""The standard format's header and section headings, in a person's own file (#806).

:func:`add_standard_format` adds them and touches nothing else: no line of the
file is changed, moved or removed, so comments, functions and layout stay as
they were written. It is what Convert to Standard Format does.

The headings go where the file's own order allows, reading its top-level
statements:

- *Compositions* before the first statement that builds a Composition;
- *Projections* before the projections that stand just before that, or, when
  the file makes none there, empty, right above Compositions;
- *Mechanisms* before the first mechanism, or empty above Projections;
- *Scheduling* before the first scheduling statement that follows everything
  else done to the Compositions, if there is one.

So whatever is under Mechanisms or Projections comes before the first
Composition, which is what adding a node or a connection needs. A heading the
file already has in that place is kept as it is.

The statements are read by the names they call, not by running them, so this
also serves file_writer.py, where each edit looks for its place.
"""

from __future__ import annotations

import ast
import re

HEADER = "# PsyNeuLink Model File"
_RULE = "# " + "=" * 60
# The header comes first, or after the two lines that only work on top:
# "#!/usr/bin/env python" and "# -*- coding: utf-8 -*-".
_TOP_LINES = r"(?:\#!.*\r?\n)?(?:\#.*?coding[:=].*\r?\n)?"
_STANDARD = re.compile(rf"\s*{_TOP_LINES}\s*{re.escape(HEADER)}")

# PsyNeuLink's classes end in what they are, except these.
_OTHER_NAMES = {"DDM": "mechanism", "RegressionCFA": "composition", "CompositionFunctionApproximator": "composition"}


def is_standard(source: str) -> bool:
    """Whether ``source`` has the standard format's header."""
    return _STANDARD.match(source) is not None


def _kind_of_name(name: str) -> str | None:
    return _OTHER_NAMES.get(name) or next(
        (k for k in ("composition", "mechanism", "projection") if name.endswith(k.capitalize())), None)


def _calls(node: ast.AST):
    """The names ``node`` calls when it runs: not those inside a function it
    defines, but those of what runs as it is defined: its default arguments
    and decorators, and a class's bases and body (#834)."""
    todo = [node]
    while todo:
        n = todo.pop()
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            todo.extend(d for d in (*n.args.defaults, *n.args.kw_defaults) if d is not None)
            todo.extend(getattr(n, "decorator_list", []))
            continue
        if isinstance(n, ast.ClassDef):
            todo.extend((*n.bases, *(k.value for k in n.keywords), *n.decorator_list, *n.body))
            continue
        if isinstance(n, ast.Call):
            name = n.func.attr if isinstance(n.func, ast.Attribute) else getattr(n.func, "id", None)
            if name:
                yield name
        todo.extend(ast.iter_child_nodes(n))


def built_by(tree: ast.Module) -> list[set[str]]:
    """What each top-level statement builds: any of "mechanism", "projection"
    and "composition", also through the file's own functions and classes."""
    own: dict[str, ast.AST] = {
        n.name: n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
    known: dict[str, set[str]] = {}

    def of_name(name: str) -> set[str]:
        if name in known:
            return known[name]
        known[name] = set()  # a function that calls itself
        node = own.get(name)
        if node is None:
            kind = _kind_of_name(name)
            found = {kind} if kind else set()
        elif isinstance(node, ast.ClassDef):
            found = {k for b in node.bases if (k := _kind_of_name(getattr(b, "attr", getattr(b, "id", ""))))}
        else:
            found = set().union(*(of_calls(s) for s in node.body))
        known[name] = found
        return found

    def of_calls(node: ast.AST) -> set[str]:
        return set().union(*(of_name(n) for n in _calls(node)))

    return [of_calls(stmt) for stmt in tree.body]


def is_scheduling(stmt: ast.stmt) -> bool:
    """``comp.scheduler.…`` called or set, or ``comp.termination_processing = …``."""
    def about(node: ast.AST) -> bool:
        while isinstance(node, (ast.Attribute, ast.Call, ast.Subscript)):
            if isinstance(node, ast.Attribute) and node.attr in ("scheduler", "termination_processing"):
                return True
            node = node.func if isinstance(node, ast.Call) else node.value
        return False

    if isinstance(stmt, ast.Expr):
        return isinstance(stmt.value, ast.Call) and about(stmt.value.func)
    return isinstance(stmt, (ast.Assign, ast.AugAssign)) and any(
        about(t) for t in (stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target]))


def is_construction(stmt: ast.stmt) -> bool:
    """A bare or assigned ``comp.add_…(…)``."""
    value = getattr(stmt, "value", None) if isinstance(stmt, (ast.Expr, ast.Assign, ast.AnnAssign)) else None
    return (isinstance(value, ast.Call) and isinstance(value.func, ast.Attribute) and value.func.attr.startswith("add_")
            and not is_scheduling(stmt))


def start_line(tree: ast.Module, at: int) -> int:
    """The 0-based line of statement ``at``, or of the earlier one it shares a line with."""
    while at and (tree.body[at - 1].end_lineno or 0) >= tree.body[at].lineno:
        at -= 1
    stmt = tree.body[at]
    return min([stmt.lineno, *(d.lineno for d in getattr(stmt, "decorator_list", []))]) - 1


def above_comments(lines: list[str], line: int) -> int:
    """The line above which something new goes so as not to part ``line`` from
    the comments right above it, or from the heading above those."""
    while line and lines[line - 1].startswith("#"):
        line -= 1
    blank = line
    while blank and not lines[blank - 1].strip():
        blank -= 1
    if blank < line and blank and lines[blank - 1].startswith("#") and "====" in lines[blank - 1]:
        while blank and lines[blank - 1].startswith("#"):
            blank -= 1
        return blank
    return line


def heading(line: str) -> str | None:
    """The section a top-level comment names, as the first word it starts with."""
    if not line.startswith("#"):
        return None
    word = re.match(r"[A-Za-z]+", line.lstrip("#").strip(" *=-"))
    word = word[0].lower() if word else ""
    return next((s for s in ("mechanism", "projection", "composition", "scheduling") if word in (s, s + "s")), None)


def _has_heading(lines: list[str], section: str, start: int, end: int) -> bool:
    return any(heading(line) == section for line in lines[max(start, 0):end])


def _add_alias(lines: list[str], tree: ast.Module) -> int | None:
    """The line for ``import psyneulink as pnl``, which the code PsyNeuView
    adds needs, or None when the file has it."""
    after = 0
    for at, stmt in enumerate(tree.body):
        if isinstance(stmt, ast.Import) and any(a.name == "psyneulink" and a.asname == "pnl" for a in stmt.names):
            return None
        if isinstance(stmt, (ast.Import, ast.ImportFrom)):
            names = [a.name for a in stmt.names] if isinstance(stmt, ast.Import) else [stmt.module or ""]
            if any(n.split(".")[0] == "psyneulink" for n in names) or (
                    isinstance(stmt, ast.ImportFrom) and stmt.module == "__future__"):
                # Not between two statements on one line.
                while at + 1 < len(tree.body) and tree.body[at + 1].lineno <= (tree.body[at].end_lineno or 0):
                    at += 1
                after = tree.body[at].end_lineno or 0
    if any(isinstance(n, ast.Name) and n.id == "pnl" and isinstance(n.ctx, ast.Store) for n in ast.walk(tree)):
        raise ValueError("this file uses the name pnl for something else, and the standard format needs it for PsyNeuLink.")
    if after:
        return after
    first = 1 if ast.get_docstring(tree) is not None else 0
    return start_line(tree, first) if first < len(tree.body) else len(lines)


def _alias_line(tree: ast.Module) -> int:
    """The 0-based line of the file's first ``import psyneulink as pnl``."""
    return next(stmt.lineno - 1 for stmt in tree.body if isinstance(stmt, ast.Import)
                and any(a.name == "psyneulink" and a.asname == "pnl" for a in stmt.names))


def add_standard_format(source: str, *, version: str) -> str:
    """``source`` with the standard header, the headings and, if it is
    missing, ``import psyneulink as pnl``. Raises ValueError when it can't."""
    if is_standard(source):
        return source
    source = source.removeprefix("﻿")
    tree = ast.parse(source)
    end = "\r" if "\r\n" in source else ""
    lines = source.split("\n")
    kinds = built_by(tree)
    added: list[tuple[int, int, list[str]]] = []  # line, order on that line, text

    def add_heading(line: int, title: str, order: int) -> None:
        added.append((line, order, [_RULE, f"# {title}", _RULE, ""]))

    composition = next((i for i, k in enumerate(kinds) if "composition" in k), None)
    model = None
    if composition is not None:
        stmt = tree.body[composition]
        target = stmt.targets[0] if isinstance(stmt, ast.Assign) else None
        if isinstance(target, ast.Tuple):  # comp, first_node = make()
            target = target.elts[0]
        model = target.id if isinstance(target, ast.Name) else None
        first = composition
        while first and "projection" in kinds[first - 1] and "mechanism" not in kinds[first - 1]:
            first -= 1
        # Back past what stands between projections and the Composition, if
        # projections come before it: `pathway = [a, p, b]`.
        for i in range(composition - 1, -1, -1):
            if "mechanism" in kinds[i]:
                break
            if "projection" in kinds[i]:
                first = i
        mechanism = next((i for i in range(first) if "mechanism" in kinds[i]), first)
        at = {name: above_comments(lines, start_line(tree, i))
              for name, i in (("mechanism", mechanism), ("projection", first), ("composition", composition))}
        c_line = start_line(tree, composition)
        if not _has_heading(lines, "mechanism", 0, start_line(tree, mechanism)):
            add_heading(at["mechanism"], "Mechanisms", 1)
        if not _has_heading(lines, "projection", start_line(tree, mechanism) if mechanism < first else 0, c_line):
            add_heading(at["projection"], "Projections", 2)
        if not _has_heading(lines, "composition", start_line(tree, first) if first < composition else at["composition"], c_line):
            add_heading(at["composition"], "Compositions", 3)
        built = max([composition, *(i for i, s in enumerate(tree.body) if is_construction(s) or "composition" in kinds[i])])
        scheduling = next((i for i in range(built + 1, len(tree.body)) if is_scheduling(tree.body[i])), None)
        if scheduling is not None and not _has_heading(lines, "scheduling", c_line, start_line(tree, scheduling)):
            add_heading(above_comments(lines, start_line(tree, scheduling)), "Scheduling", 4)

    alias = _add_alias(lines, tree)
    # Code PsyNeuView adds under a heading needs pnl. When the file imports it
    # below that heading, as it does when the Composition is made on the
    # import's own line (#834), pnl is imported again right above it.
    first_heading = min((line for line, order, _ in added if order in (1, 2, 3)), default=None)
    if first_heading is not None and (alias if alias is not None else _alias_line(tree)) >= first_heading:
        alias = first_heading
    if alias is not None:
        added.append((alias, 0, ["import psyneulink as pnl"]))
    top = len(re.match(_TOP_LINES, source)[0].split("\n")) - 1
    added.append((top, -1, [HEADER, "# Format Version: 1.0", f"# PsyNeuLink: {version}",
                           *([f"# Model: {model}"] if model else [])]))

    out: list[str] = []
    at = 0
    for line, order, text in sorted(added, key=lambda a: a[:2]):
        out += lines[at:line]
        at = line
        if text[0] == _RULE and out and out[-1].strip():
            out.append(end)
        out += [t + end for t in text]
        if order == -1 and line < len(lines) and lines[line].strip():
            out.append(end)
    return "\n".join(out + lines[at:])
