"""Trial sets written into the model's code (#673).

A trial set is a module-level dict in the shape PsyNeuLink already takes, named
by its variable (``_find_input_sets`` in ``sandbox_worker`` finds them, #1216):

- a Run set, the shape ``Composition.run`` takes::

      congruent = {
          color_input: ["red", "green"],
          word_input: [[1, 0], [0, 1]],
      }

- a Learn set, the shape ``Composition.learn`` takes::

      xor_gate = {
          "inputs": {inputs: [[0, 0], [0, 1], [1, 0], [1, 1]]},
          "targets": {output: [[0], [1], [1], [0]]},
          "epochs": 100,
      }

No new format: the code stays the one place the sets live. This module writes,
renames, duplicates and deletes such dicts (each one write, so one Undo), and
reads trials from a CSV, YAML or JSON file, and writes a set back out to one.

Every write is checked by the caller: the source must still parse (the
writer's own check) and the model must still build (the structural-change
route puts the file back when it doesn't).
"""

from __future__ import annotations

import ast
import csv
import io
import json
import keyword
import math
import re
from typing import Any

import yaml

#: Wrap a node's trials at this width, so a large set stays compact: a few
#: long lines, never one number per line.
LINE_WIDTH = 88

#: Largest file read for an import, in bytes.
MAX_IMPORT_BYTES = 5 * 1024 * 1024

#: The file types an import reads.
IMPORT_SUFFIXES = (".csv", ".tsv", ".txt", ".yaml", ".yml", ".json")

SET_ACTIONS = ("add_trial_set", "rename_trial_set", "duplicate_trial_set", "delete_trial_set")


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------


def _parse(source: str) -> ast.Module:
    try:
        return ast.parse(source)
    except SyntaxError as e:
        raise ValueError(
            f"The code has a mistake on line {e.lineno} ({e.msg}). "
            "Fix it first, then try again."
        ) from e


def _top_level_names(tree: ast.Module) -> set[str]:
    """Every name the module binds at the top level."""
    names: set[str] = set()
    for stmt in tree.body:
        if isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            names.add(stmt.name)
        elif isinstance(stmt, (ast.Import, ast.ImportFrom)):
            for alias in stmt.names:
                names.add((alias.asname or alias.name).split(".")[0])
        else:
            for node in ast.walk(stmt):
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
                    names.add(node.id)
    return names


def check_set_name(source: str, name: str) -> None:
    """Refuse a name that can't be a new trial set, saying why in plain words."""
    name = (name or "").strip()
    if not name:
        raise ValueError("Give the set a name.")
    if not name.isidentifier() or not name.isascii():
        raise ValueError(
            f"“{name}” can't be a Python name: use letters, digits and _, "
            "and don't start with a digit."
        )
    if keyword.iskeyword(name) or keyword.issoftkeyword(name):
        raise ValueError(f"“{name}” is a Python word; choose another name.")
    if name.startswith("_"):
        raise ValueError(
            "A name starting with _ is hidden from the Run and Learn tabs; "
            "start it with a letter."
        )
    if name in _top_level_names(_parse(source)):
        raise ValueError(f"The code already uses the name “{name}”; choose another.")


# ---------------------------------------------------------------------------
# Writing values
# ---------------------------------------------------------------------------


def _number(v: Any) -> str:
    if isinstance(v, bool):
        return "1" if v else "0"
    if not isinstance(v, (int, float)) or (isinstance(v, float) and not math.isfinite(v)):
        raise ValueError(f"{v!r} isn't a number PsyNeuView can write.")
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e15:
        return str(int(v))
    return repr(v)


def format_value(v: Any) -> str:
    """One trial (or part of one) as Python: numbers, lists, or a label's text."""
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, (list, tuple)):
        return "[" + ", ".join(format_value(x) for x in v) + "]"
    return _number(v)


def _check_trials(trials: Any, where: str, labels: bool) -> list:
    if not isinstance(trials, list) or not trials:
        raise ValueError(f"{where} has no trials.")

    def ok(v: Any, top: bool) -> bool:
        if isinstance(v, str):
            return labels
        if isinstance(v, list):
            return bool(v) and all(ok(x, False) for x in v)
        return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

    for i, trial in enumerate(trials):
        if not ok(trial, True):
            kind = "numbers or labels" if labels else "numbers"
            raise ValueError(f"{where}, trial {i + 1}: expected {kind}, got {trial!r}.")
    return trials


def _node_lines(entries: list[tuple[str, list]], indent: str) -> list[str]:
    """``key: [trial, trial, …],`` for each node, wrapped compactly."""
    out: list[str] = []
    for key, trials in entries:
        body = ", ".join(format_value(t) for t in trials)
        first = f"{indent}{key}: ["
        if len(first) + len(body) + 2 <= LINE_WIDTH:
            out.append(f"{first}{body}],")
            continue
        out.append(first)
        # Break between trials only, never inside one.
        line = indent + "    "
        for i, t in enumerate(trials):
            piece = format_value(t) + ","
            if line.strip() and len(line) + 1 + len(piece) > LINE_WIDTH:
                out.append(line.rstrip())
                line = indent + "    "
            line += ("" if not line.strip() else " ") + piece
        if line.strip():
            out.append(line.rstrip())
        out.append(f"{indent}],")
    return out


def format_set(
    name: str,
    kind: str,
    inputs: list[tuple[str, list]],
    targets: list[tuple[str, list]] | None = None,
    epochs: int | None = None,
) -> str:
    """The set's assignment, in PsyNeuLink's own shape for ``kind``."""
    if kind == "learn":
        lines = [f"{name} = {{", '    "inputs": {']
        lines += _node_lines(inputs, " " * 8)
        lines.append("    },")
        if targets:
            lines.append('    "targets": {')
            lines += _node_lines(targets, " " * 8)
            lines.append("    },")
        if epochs:
            lines.append(f'    "epochs": {int(epochs)},')
        lines.append("}")
        return "\n".join(lines)
    return "\n".join([f"{name} = {{", *_node_lines(inputs, " " * 4), "}"])


# ---------------------------------------------------------------------------
# Edits
# ---------------------------------------------------------------------------


def _set_statement(tree: ast.Module, name: str) -> ast.Assign:
    found = [
        stmt for stmt in tree.body
        if isinstance(stmt, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id == name for t in stmt.targets)
    ]
    if not found:
        raise ValueError(f"There's no trial set called “{name}” at the top level of the code.")
    return found[-1]


def _top_level_assigned(tree: ast.Module) -> set[str]:
    return {
        t.id
        for stmt in tree.body if isinstance(stmt, ast.Assign)
        for t in stmt.targets if isinstance(t, ast.Name)
    }


def _node_key(var_name: str, node_name: str | None, comp_var: str, defined: set[str]) -> str:
    """How the set refers to a node: its variable, or ``comp.nodes["name"]``
    for a node written inside another call, with no variable of its own."""
    if var_name in defined:
        return var_name
    return f"{comp_var}.nodes[{json.dumps(node_name or var_name)}]"


def _insert_line(source: str, tree: ast.Module, comp_var: str, node_vars: list[str]) -> int:
    """The 1-based line after which a new set goes: once the composition has
    all its nodes and every node the set names is defined."""
    from app.services.file_writer import _after_endpoints_added

    ends = [stmt.end_lineno or stmt.lineno for stmt in tree.body
            if isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id in node_vars for t in stmt.targets)]
    # An endpoint no statement adds sends it to the end of the composition's
    # construction, which is what a set needs.
    built = _after_endpoints_added(source, comp_var, node_vars or ["\0"])
    if built is None:
        # Not built at the top level: after the last top-level statement, but
        # before a `if __name__ == "__main__":` block.
        main = [s.lineno - 1 for s in tree.body
                if isinstance(s, ast.If) and "__name__" in ast.unparse(s.test)]
        built = (main[0] if main else (tree.body[-1].end_lineno if tree.body else 0)) or 0
    return max([built, *ends])


def _splice(source: str, after_line: int, block: str) -> str:
    lines = source.splitlines()
    insert = ["", *block.splitlines()]
    if after_line < len(lines) and lines[after_line].strip():
        insert.append("")
    lines[after_line:after_line] = insert
    return "\n".join(lines) + ("\n" if source.endswith("\n") or not source else "")


def add_set(source: str, changes: dict) -> str:
    """Write a new set into the code.

    ``changes``: ``name``, ``kind`` ("run" or "learn"), ``composition`` (its
    variable), ``inputs`` and, for Learn, ``targets`` (each ``{node variable:
    [trial, …]}``), ``epochs``, ``node_names`` ({variable: node name}), and
    ``existing_sets`` (the sets already in the code, which it goes after).
    """
    name = (changes.get("name") or "").strip()
    check_set_name(source, name)
    tree = _parse(source)
    kind = changes.get("kind", "run")
    if kind not in ("run", "learn"):
        raise ValueError(f"Unknown kind of trial set: {kind!r}")
    comp_var = changes.get("composition")
    if not comp_var:
        raise ValueError("Which composition the set is for wasn't given.")
    names = changes.get("node_names") or {}
    defined = _top_level_assigned(tree)
    inputs = changes.get("inputs") or {}
    targets = changes.get("targets") or {}
    if not inputs:
        raise ValueError("There are no trials to save.")

    def entries(values: dict, labels: bool) -> list[tuple[str, list]]:
        return [
            (_node_key(var, names.get(var), comp_var, defined),
             _check_trials(trials, names.get(var) or var, labels))
            for var, trials in values.items()
        ]

    run_labels = kind == "run"
    ins = entries(inputs, run_labels)
    tgts = entries(targets, False) if kind == "learn" else []
    counts = {len(t) for _, t in ins + tgts}
    if len(counts) != 1:
        raise ValueError("Every node needs the same number of trials.")
    epochs = changes.get("epochs")
    if epochs is not None and (not isinstance(epochs, int) or epochs < 1):
        raise ValueError("Epochs must be a whole number, 1 or more.")
    block = format_set(name, kind, ins, tgts, epochs)
    at = _insert_line(source, tree, comp_var, [v for v in inputs if v in defined]
                      + [v for v in targets if v in defined])
    # After the sets already there (``existing_sets``), so the selector lists
    # them in the order they were made.
    existing = set(changes.get("existing_sets") or [])
    ends = [stmt.end_lineno or stmt.lineno for stmt in tree.body
            if isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id in existing for t in stmt.targets)]
    main = [s.lineno - 1 for s in tree.body
            if isinstance(s, ast.If) and "__name__" in ast.unparse(s.test)]
    ends = [e for e in ends if not main or e <= main[0]]
    at = max([at, *ends])
    return _splice(source, at, block)


def _line_offsets(source: str) -> list[int]:
    offsets, total = [0], 0
    for line in source.splitlines(keepends=True):
        total += len(line)
        offsets.append(total)
    return offsets


def _char_col(source_lines: list[str], lineno: int, byte_col: int) -> int:
    """ast gives columns in UTF-8 bytes; strings index by character."""
    return len(source_lines[lineno - 1].encode("utf-8")[:byte_col].decode("utf-8", "replace"))


def _uses(tree: ast.Module, name: str) -> list[ast.Name]:
    """Every ``name`` that means the module-level one: not inside a function
    or class that binds its own ``name``."""
    found: list[ast.Name] = []

    def binds_locally(fn: ast.AST) -> bool:
        args = getattr(fn, "args", None)
        if args is not None:
            every = args.posonlyargs + args.args + args.kwonlyargs
            every += [a for a in (args.vararg, args.kwarg) if a]
            if any(a.arg == name for a in every):
                return True
        body = fn.body if isinstance(fn.body, list) else [fn.body]
        globals_ = {n for s in ast.walk(fn) if isinstance(s, ast.Global) for n in s.names}
        if name in globals_:
            return False
        return any(isinstance(n, ast.Name) and n.id == name and isinstance(n.ctx, ast.Store)
                   for s in body for n in ast.walk(s))

    def visit(node: ast.AST) -> None:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)):
            if not isinstance(node, ast.ClassDef) and binds_locally(node):
                return
        if isinstance(node, ast.Name) and node.id == name:
            found.append(node)
        for child in ast.iter_child_nodes(node):
            visit(child)

    visit(tree)
    return found


def rename_set(source: str, changes: dict) -> str:
    """Rename a set and every use of it in the code."""
    old = changes.get("name") or ""
    new = (changes.get("new_name") or "").strip()
    tree = _parse(source)
    _set_statement(tree, old)
    if new == old:
        return source
    check_set_name(source, new)
    lines = source.splitlines(keepends=True)
    offsets = _line_offsets(source)
    spans = sorted(
        (offsets[n.lineno - 1] + _char_col(lines, n.lineno, n.col_offset)
         for n in _uses(tree, old)),
        reverse=True,
    )
    for start in spans:
        source = source[:start] + new + source[start + len(old):]
    return source


def duplicate_set(source: str, changes: dict) -> str:
    """Copy a set under a new name, written just after it."""
    old = changes.get("name") or ""
    new = (changes.get("new_name") or "").strip()
    tree = _parse(source)
    stmt = _set_statement(tree, old)
    check_set_name(source, new)
    lines = source.splitlines()
    block = lines[stmt.lineno - 1:stmt.end_lineno]
    target = next(t for t in stmt.targets if isinstance(t, ast.Name) and t.id == old)
    col = _char_col(lines, target.lineno, target.col_offset)
    first = block[target.lineno - stmt.lineno]
    block[target.lineno - stmt.lineno] = first[:col] + new + first[col + len(old):]
    return _splice(source, stmt.end_lineno, "\n".join(block))


def delete_set(source: str, changes: dict) -> str:
    """Remove a set from the code, unless the code still uses it."""
    name = changes.get("name") or ""
    tree = _parse(source)
    stmt = _set_statement(tree, name)
    own = {id(t) for t in stmt.targets}
    others = [n for n in _uses(tree, name) if id(n) not in own]
    if others:
        where = ", ".join(str(n.lineno) for n in others[:3])
        raise ValueError(
            f"The code uses “{name}” on line {where}; remove that use first, "
            "or the model won't build."
        )
    lines = source.splitlines()
    start, end = stmt.lineno - 1, stmt.end_lineno
    # Take one blank line with it, so deleting doesn't leave a gap.
    if start > 0 and not lines[start - 1].strip() and (end >= len(lines) or not lines[end].strip()):
        start -= 1
    del lines[start:end]
    return "\n".join(lines) + ("\n" if source.endswith("\n") else "")


def failed_to_build(source: str, changes: dict, model: dict) -> str | None:
    """Why the set this change wrote stopped the model building, or None.

    The loader skips a top-level statement that raises and carries on
    (``skippedStatements``), so a set naming something undefined still
    "loads"; it's caught here by the lines of the set's own statement.
    """
    if model.get("error"):
        return str(model["error"])
    names = {changes.get("name"), changes.get("new_name")} - {None, ""}
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return str(e)
    spans = [
        (stmt.lineno, stmt.end_lineno or stmt.lineno) for stmt in tree.body
        if isinstance(stmt, ast.Assign)
        and any(isinstance(t, ast.Name) and t.id in names for t in stmt.targets)
    ]
    for skipped in model.get("skippedStatements") or []:
        line = skipped.get("line") or 0
        if any(a <= line <= b for a, b in spans):
            return f"line {line}: {skipped.get('error')}"
    return None


def apply(source: str, changes: dict) -> str:
    action = changes.get("action")
    if action == "add_trial_set":
        return add_set(source, changes)
    if action == "rename_trial_set":
        return rename_set(source, changes)
    if action == "duplicate_trial_set":
        return duplicate_set(source, changes)
    if action == "delete_trial_set":
        return delete_set(source, changes)
    raise ValueError(f"Unknown trial set action: {action}")


# ---------------------------------------------------------------------------
# Reading trials from a file
# ---------------------------------------------------------------------------
#
# ``nodes`` describes what the file may give values to, as the tab knows it:
#   [{"varName", "name", "role": "input" | "target",
#     "ports": [{"name", "size", "labels": {label: [numbers]}}]}]
# A trial comes back the way the Run tab sends it: for a one-port node, the
# port's numbers or a label's text; for several ports, one of those per port.


class _Errors:
    def __init__(self) -> None:
        self.items: list[dict] = []

    def add(self, message: str, row: int | None = None, column: str | None = None) -> None:
        if len(self.items) < 200:
            self.items.append({"row": row, "column": column, "message": message})


def _labels_text(port: dict) -> str:
    labels = list((port.get("labels") or {}).keys())
    return f", or one of its labels ({', '.join(labels)})" if labels else ""


def _cell_value(text: Any, port: dict, allow_labels: bool) -> tuple[Any, str | None]:
    """One port's value from a cell: (value, None) or (None, why not)."""
    size = int(port.get("size") or 1)
    labels = port.get("labels") or {}
    if isinstance(text, str):
        s = text.strip()
        if s in labels:
            return (s if allow_labels else list(labels[s])), None
        if s == "":
            return None, "is empty"
        if s.startswith("["):
            try:
                value = json.loads(s)
            except json.JSONDecodeError:
                try:
                    value = ast.literal_eval(s)
                except (ValueError, SyntaxError):
                    return None, f"“{s}” isn't a list of numbers like [1, 0]"
        else:
            try:
                value = float(s)
            except ValueError:
                return None, (f"“{s}” isn't a number, a list like [1, 0]{_labels_text(port)}")
    else:
        value = text
    if isinstance(value, str):
        return _cell_value(value, port, allow_labels)
    if isinstance(value, bool):
        return None, f"“{value}” isn't a number"
    if isinstance(value, (int, float)):
        value = [value]
    if isinstance(value, list) and len(value) == 1 and isinstance(value[0], list):
        value = value[0]
    if not isinstance(value, list) or not all(
        isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in value
    ):
        return None, f"“{text}” isn't a list of numbers like [1, 0]{_labels_text(port)}"
    if len(value) != size:
        return None, f"has {len(value)} number{'s' if len(value) != 1 else ''}; this port takes {size}"
    return [float(x) if not float(x).is_integer() else int(x) for x in value], None


def _find_node(nodes: list[dict], key: str) -> dict | None:
    key = key.strip()
    for match in (lambda n: n.get("name") == key, lambda n: n.get("varName") == key,
                  lambda n: (n.get("name") or "").lower() == key.lower()):
        for n in nodes:
            if match(n):
                return n
    # A node name carrying PsyNeuLink's session suffix ("a-1") matches "a".
    for n in nodes:
        if (n.get("name") or "").startswith(f"{key}-"):
            return n
    return None


_HEADER = re.compile(r"^(?P<node>[^\[\]]+?)\s*(?:\[(?P<a>[^\]]+)\])?\s*(?:\[(?P<b>\d+)\])?$")


def _header_slot(header: str, nodes: list[dict]) -> tuple[dict, int, int | None] | str:
    """(node, port, element or None) for a CSV column, or why it names nothing."""
    m = _HEADER.match(header.strip())
    if not m:
        return f"“{header}” isn't a node name, node[port] or node[0]"
    node = _find_node(nodes, m["node"])
    if node is None:
        names = ", ".join(n.get("name") or n.get("varName") for n in nodes)
        return f"“{m['node']}” isn't one of the nodes this takes ({names})"
    ports = node.get("ports") or [{"size": 1}]
    a, b = m["a"], m["b"]
    if a is None:
        if len(ports) > 1:
            return f"{node['name']} has {len(ports)} ports; name one, as {node['name']}[{ports[0].get('name') or 0}]"
        return node, 0, None
    a = a.strip()
    port = next((i for i, p in enumerate(ports) if p.get("name") == a), None)
    if port is None and a.isdigit():
        if len(ports) == 1:
            if b is not None:
                return f"“{header}”: {node['name']} has one port"
            elem = int(a)
            if elem >= int(ports[0].get("size") or 1):
                return f"“{header}”: {node['name']} has {ports[0].get('size')} numbers, counted from 0"
            return node, 0, elem
        port = int(a)
        if port >= len(ports):
            return f"“{header}”: {node['name']} has {len(ports)} ports, counted from 0"
    if port is None:
        return f"“{header}”: {node['name']} has no port called {a}"
    if b is not None and int(b) >= int(ports[port].get("size") or 1):
        return f"“{header}”: that port has {ports[port].get('size')} numbers, counted from 0"
    return node, port, (int(b) if b is not None else None)


def _assemble(per_node: dict[str, list[list]], nodes: list[dict]) -> dict[str, list]:
    """Each node's trials as the tab sends them: one port's value alone,
    several ports' as a list."""
    out = {}
    for n in nodes:
        rows = per_node.get(n["varName"])
        if rows is None:
            continue
        out[n["varName"]] = [r[0] if len(r) == 1 else r for r in rows]
    return out


def _parse_csv(text: str, nodes: list[dict], allow_labels: bool, errors: _Errors) -> dict:
    dialect = "excel-tab" if text.count("\t") > text.count(",") else "excel"
    rows = [r for r in csv.reader(io.StringIO(text), dialect=dialect)]
    numbered = [(i + 1, r) for i, r in enumerate(rows) if any(c.strip() for c in r)]
    if not numbered:
        errors.add("The file is empty.")
        return {"per_node": {}, "trials": 0, "header": [], "rows": []}
    _, header = numbered[0]
    data = numbered[1:]
    slots: list[tuple[dict, int, int | None] | None] = []
    for col in header:
        slot = _header_slot(col, nodes) if col.strip() else "an empty column heading"
        if isinstance(slot, str):
            errors.add(slot, row=None, column=col)
            slots.append(None)
        else:
            slots.append(slot)
    # Which columns give each port: one whole column, or one per number.
    cover: dict[tuple[str, int], dict] = {}
    for c, slot in enumerate(slots):
        if slot is None:
            continue
        node, port, elem = slot
        entry = cover.setdefault((node["varName"], port), {"whole": None, "elems": {}})
        if elem is None:
            if entry["whole"] is not None:
                errors.add(f"{header[c]} is given twice", column=header[c])
            entry["whole"] = c
        else:
            entry["elems"][elem] = c
    for n in nodes:
        for p, port in enumerate(n.get("ports") or [{"size": 1}]):
            entry = cover.get((n["varName"], p))
            label = n["name"] if len(n.get("ports") or [1]) == 1 else f"{n['name']}[{port.get('name') or p}]"
            if entry is None:
                errors.add(f"No column for {label}.")
            elif entry["whole"] is None:
                size = int(port.get("size") or 1)
                missing = [i for i in range(size) if i not in entry["elems"]]
                if missing:
                    errors.add(f"No column for {label}[{missing[0]}].")
    per_node: dict[str, list[list]] = {n["varName"]: [] for n in nodes}
    for t, (line, row) in enumerate(data, start=1):
        for n in nodes:
            ports = n.get("ports") or [{"size": 1}]
            trial: list = []
            for p, port in enumerate(ports):
                entry = cover.get((n["varName"], p))
                if entry is None:
                    trial.append(None)
                    continue
                if entry["whole"] is not None:
                    c = entry["whole"]
                    cell = row[c] if c < len(row) else ""
                    value, why = _cell_value(cell, port, allow_labels)
                    if why:
                        errors.add(f"Row {t}, column {header[c]}: {why}.", row=t, column=header[c])
                    trial.append(value)
                    continue
                vec = []
                for i in range(int(port.get("size") or 1)):
                    c = entry["elems"].get(i)
                    cell = (row[c] if c is not None and c < len(row) else "").strip()
                    try:
                        vec.append(float(cell) if not float(cell).is_integer() else int(float(cell)))
                    except ValueError:
                        col = header[c] if c is not None else f"{n['name']}[{i}]"
                        errors.add(f"Row {t}, column {col}: “{cell}” isn't a number.", row=t, column=col)
                        vec.append(None)
                trial.append(vec)
            per_node[n["varName"]].append(trial)
    return {"per_node": per_node, "trials": len(data), "header": header,
            "rows": [r for _, r in data[:200]]}


def _parse_mapping(obj: Any, nodes: list[dict], allow_labels: bool, errors: _Errors) -> dict:
    """``{node: [trial, …]}``, keyed by node name or variable."""
    per_node: dict[str, list[list]] = {}
    if not isinstance(obj, dict):
        errors.add("Expected node names, each with a list of trials.")
        return {"per_node": {}, "trials": 0}
    for key, trials in obj.items():
        node = _find_node(nodes, str(key))
        if node is None:
            names = ", ".join(n.get("name") or n.get("varName") for n in nodes)
            errors.add(f"“{key}” isn't one of the nodes this takes ({names}).", column=str(key))
            continue
        if not isinstance(trials, list):
            trials = [trials]
        ports = node.get("ports") or [{"size": 1}]
        rows = []
        for t, trial in enumerate(trials, start=1):
            values = trial if len(ports) > 1 else [trial]
            if len(ports) > 1 and (not isinstance(trial, list) or len(trial) != len(ports)):
                errors.add(f"Trial {t}, {node['name']}: give one value for each of its {len(ports)} ports.",
                           row=t, column=node["name"])
                rows.append([None] * len(ports))
                continue
            row = []
            for p, port in enumerate(ports):
                value, why = _cell_value(values[p], port, allow_labels)
                if why:
                    errors.add(f"Trial {t}, {node['name']}: {why}.", row=t, column=node["name"])
                row.append(value)
            rows.append(row)
        per_node[node["varName"]] = rows
    for n in nodes:
        if n["varName"] not in per_node:
            errors.add(f"Nothing given for {n['name']}.")
    lengths = {len(r) for r in per_node.values()}
    if len(lengths) > 1:
        errors.add("Every node needs the same number of trials.")
    return {"per_node": per_node, "trials": max(lengths) if lengths else 0}


def parse_trials_file(text: str, fmt: str, nodes: list[dict], kind: str = "run") -> dict:
    """Trials from a CSV, YAML or JSON file, checked against ``nodes``.

    Returns ``{"inputs", "targets", "epochs", "trials", "errors", "header",
    "rows"}``; ``errors`` names the row (trial) and column of each problem,
    and the trials are usable only when it is empty.
    """
    errors = _Errors()
    fmt = (fmt or "csv").lower().lstrip(".")
    ins = [n for n in nodes if n.get("role", "input") == "input"]
    tgts = [n for n in nodes if n.get("role") == "target"]
    allow_labels = kind == "run"
    epochs = None
    header: list[str] = []
    rows: list[list[str]] = []
    if fmt in ("csv", "tsv", "txt"):
        got = _parse_csv(text, ins + tgts, allow_labels, errors)
        per_node, trials = got["per_node"], got["trials"]
        header, rows = got["header"], got["rows"]
        if trials == 0 and not errors.items:
            errors.add("The file has a heading row but no trials.")
    elif fmt in ("yaml", "yml", "json"):
        try:
            obj = json.loads(text) if fmt == "json" else yaml.safe_load(text)
        except (json.JSONDecodeError, yaml.YAMLError) as e:
            mark = getattr(e, "problem_mark", None)
            line = getattr(e, "lineno", None) or (mark.line + 1 if mark else None)
            errors.add(f"The file can't be read{f' (line {line})' if line else ''}: "
                       f"{getattr(e, 'problem', None) or getattr(e, 'msg', None) or e}.")
            obj = None
        per_node, trials = {}, 0
        if obj is not None:
            if isinstance(obj, dict) and "inputs" in obj:
                a = _parse_mapping(obj.get("inputs"), ins, allow_labels, errors)
                per_node.update(a["per_node"])
                trials = a["trials"]
                if tgts or "targets" in obj:
                    b = _parse_mapping(obj.get("targets") or {}, tgts, False, errors)
                    per_node.update(b["per_node"])
                    if b["trials"] and trials and b["trials"] != trials:
                        errors.add("The inputs and targets have different numbers of trials.")
                e = obj.get("epochs")
                if isinstance(e, int) and not isinstance(e, bool) and e > 0:
                    epochs = e
            elif kind == "learn" and tgts:
                errors.add("A training set needs “inputs” and “targets”, as Composition.learn takes them.")
            else:
                a = _parse_mapping(obj, ins, allow_labels, errors)
                per_node, trials = a["per_node"], a["trials"]
    else:
        errors.add(f"PsyNeuView reads CSV, YAML and JSON files, not .{fmt}.")
        per_node, trials = {}, 0
    return {
        "inputs": _assemble(per_node, ins),
        "targets": _assemble(per_node, tgts),
        "epochs": epochs,
        "trials": trials,
        "errors": errors.items,
        "header": header,
        "rows": rows,
    }


# ---------------------------------------------------------------------------
# Writing a set out to a file
# ---------------------------------------------------------------------------


def _plain(v: Any) -> Any:
    if isinstance(v, list):
        return [_plain(x) for x in v]
    if isinstance(v, float) and v.is_integer():
        return int(v)
    return v


class _FlowLists(yaml.SafeDumper):
    pass


def _represent_list(dumper: yaml.SafeDumper, data: list) -> Any:
    # A trial stays on one line, [1, 0], and each trial on a line of its own.
    flow = all(not isinstance(x, (list, dict)) for x in data)
    return dumper.represent_sequence("tag:yaml.org,2002:seq", data, flow_style=flow)


_FlowLists.add_representer(list, _represent_list)


def export_trials(
    fmt: str, kind: str, nodes: list[dict], inputs: dict, targets: dict | None = None,
    epochs: int | None = None, name: str | None = None,
) -> str:
    """A set as CSV or YAML (or JSON), keyed by node names, that
    ``parse_trials_file`` reads back."""
    by_var = {n["varName"]: n for n in nodes}
    named = lambda values: {(by_var.get(v) or {}).get("name") or v: _plain(t) for v, t in values.items()}
    fmt = fmt.lower()
    if fmt in ("yaml", "yml", "json"):
        if kind == "learn":
            obj: dict = {"inputs": named(inputs)}
            if targets:
                obj["targets"] = named(targets)
            if epochs:
                obj["epochs"] = int(epochs)
        else:
            obj = named(inputs)
        if fmt == "json":
            return json.dumps(obj, indent=2) + "\n"
        head = f"# Trial set {name}" if name else "# Trials"
        head += (", in the shape Composition.learn takes (#673)\n" if kind == "learn"
                 else ", in the shape Composition.run takes (#673)\n")
        return head + yaml.dump(obj, Dumper=_FlowLists, sort_keys=False, allow_unicode=True,
                                width=LINE_WIDTH)
    if fmt != "csv":
        raise ValueError(f"PsyNeuView writes CSV, YAML and JSON files, not .{fmt}.")
    columns: list[tuple[str, str, int | None]] = []  # (heading, var, port)
    for values in (inputs, targets or {}):
        for var in values:
            node = by_var.get(var) or {"name": var, "ports": [{}]}
            ports = node.get("ports") or [{}]
            if len(ports) == 1:
                columns.append((node["name"], var, None))
            else:
                for p, port in enumerate(ports):
                    columns.append((f"{node['name']}[{port.get('name') or p}]", var, p))
    every = {**inputs, **(targets or {})}
    count = max((len(t) for t in every.values()), default=0)

    def cell(v: Any) -> str:
        if isinstance(v, str):
            return v
        v = _plain(v)
        if isinstance(v, list) and len(v) == 1 and not isinstance(v[0], list):
            return format_value(v[0])
        return format_value(v)

    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow([c[0] for c in columns])
    for t in range(count):
        row = []
        for _, var, port in columns:
            trial = every[var][t] if t < len(every[var]) else ""
            row.append(cell(trial if port is None else trial[port]))
        w.writerow(row)
    return buf.getvalue()
