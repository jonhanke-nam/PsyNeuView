"""Add a port to a mechanism, or take one out, in the model's code (#656).

A mechanism's ports are arguments of its constructor:

* input ports: ``input_ports=[...]``, with their sizes in ``input_shapes=``;
* output ports: ``output_ports=[...]``;
* control signals: ``control_signals=[...]`` (or its alias ``control=``) on a
  ControlMechanism;
* gating signals: ``gating_signals=[...]`` (or ``gate=``) on a GatingMechanism.

"Add port" appends the new port to that list and keeps every port the
mechanism already has. When the code doesn't write the list (the mechanism
uses its default ports), the list is written out with the current ports'
names first, so they stay as they were: ``'InputPort-0'``, ``'RESULT'`` and
the like name the same default ports to PsyNeuLink. An input port's size goes
in ``input_shapes``, one entry per input port.

"Remove port" takes out a port the code declares: an entry of one of those
lists. Ports the code doesn't name (a mechanism's defaults) aren't offered.

Both are structural changes (``apply_structural_change``): one write, so one
Undo, and the route builds the model afterwards and puts the file back with
PsyNeuLink's reason when it doesn't build.
"""

from __future__ import annotations

import ast
import re

# The constructor arguments each kind of port is written in, preferred first.
PORT_KWARGS = {
    "input": ("input_ports",),
    "output": ("output_ports",),
    "control": ("control_signals", "control"),
    "gating": ("gating_signals", "gate"),
}
KIND_WORDS = {
    "input": "input port",
    "output": "output port",
    "control": "control signal",
    "gating": "gating signal",
}

_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_\-]*$")
_MAX_SIZE = 100_000


# ---- Reading the code -------------------------------------------------------


def _parse(source: str) -> ast.Module:
    try:
        return ast.parse(source)
    except SyntaxError as e:
        raise ValueError(
            f"The model's code doesn't parse (line {e.lineno}), so the port can't be "
            "added or removed. Fix the code first."
        ) from e


def _declaration(tree: ast.Module, var: str) -> ast.Call | None:
    """The call in the top-level ``var = Something(...)`` statement."""
    for stmt in tree.body:
        if (
            isinstance(stmt, ast.Assign)
            and any(isinstance(t, ast.Name) and t.id == var for t in stmt.targets)
            and isinstance(stmt.value, ast.Call)
        ):
            return stmt.value
    return None


def _keyword(call: ast.Call, names: tuple[str, ...]) -> ast.keyword | None:
    for name in names:
        for kw in call.keywords:
            if kw.arg == name:
                return kw
    return None


def _entry_name(node: ast.expr) -> str | None:
    """The port name an entry of a port list gives, when it says one:
    ``'x'``, ``{pnl.NAME: 'x', ...}``, ``{'name': 'x'}`` or
    ``pnl.InputPort(name='x', ...)``."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.Dict):
        for key, value in zip(node.keys, node.values):
            is_name = (
                (isinstance(key, ast.Constant) and key.value == "name")
                or (isinstance(key, ast.Name) and key.id == "NAME")
                or (isinstance(key, ast.Attribute) and key.attr == "NAME")
            )
            if is_name and isinstance(value, ast.Constant) and isinstance(value.value, str):
                return value.value
    if isinstance(node, ast.Call):
        for kw in node.keywords:
            if kw.arg == "name" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                return kw.value.value
    return None


def list_declared_ports(source: str) -> dict:
    """The ports each mechanism's code names, for "Remove port" (#656).

    ``{var: {"input": [...], "output": [...], "control": [...], "gating": [...]}}``,
    for each top-level ``var = Something(...)`` whose constructor writes a
    port list. Entries whose name can't be read from the code are left out.
    Code that doesn't parse lists nothing.
    """
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return {}
    out: dict[str, dict[str, list[str]]] = {}
    for stmt in tree.body:
        if not (isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Call)):
            continue
        found: dict[str, list[str]] = {}
        for kind, names in PORT_KWARGS.items():
            kw = _keyword(stmt.value, names)
            if kw is not None and isinstance(kw.value, (ast.List, ast.Tuple)):
                declared = [n for n in (_entry_name(e) for e in kw.value.elts) if n]
                if declared:
                    found[kind] = declared
        if found:
            for target in stmt.targets:
                if isinstance(target, ast.Name):
                    out[target.id] = found
    return out


# ---- Writing it -------------------------------------------------------------


def _offset(source: str, lineno: int, col: int) -> int:
    """The character offset of an AST position (``col`` counts UTF-8 bytes)."""
    lines = source.splitlines(keepends=True)
    before = sum(len(line) for line in lines[: lineno - 1])
    line = lines[lineno - 1] if lineno - 1 < len(lines) else ""
    return before + len(line.encode("utf-8")[:col].decode("utf-8", errors="ignore"))


def _span(source: str, node: ast.AST) -> tuple[int, int]:
    return (
        _offset(source, node.lineno, node.col_offset),
        _offset(source, node.end_lineno, node.end_col_offset),
    )


def _replace(source: str, node: ast.AST, text: str) -> str:
    start, end = _span(source, node)
    return source[:start] + text + source[end:]


def _add_keyword(source: str, stmt_call: ast.Call, kwarg: str, value: str) -> str:
    from app.services.file_writer import _insert_param

    start, end = _span(source, stmt_call)
    block = source[start:end]
    updated = _insert_param(block, kwarg, value)
    if updated == block:
        raise ValueError(f"Couldn't add {kwarg}= to the constructor.")
    return source[:start] + updated + source[end:]


def _remove_keyword(source: str, call: ast.Call, kw: ast.keyword) -> str:
    """Take ``kw=value`` (and its comma) out of the call."""
    start, end = _span(source, kw)
    # Eat the comma after it and the space or line break that follows, else
    # the comma before it.
    tail = source[end:]
    stripped = tail.lstrip(" \t")
    if stripped.startswith(","):
        end += len(tail) - len(stripped) + 1
        while end < len(source) and source[end] in " \t":
            end += 1
        if end < len(source) and source[end] == "\n" and source[start - 1 : start] in (" ", "\t", ""):
            # The argument was on a line of its own: take the whole line.
            line_start = source.rfind("\n", 0, start) + 1
            if not source[line_start:start].strip():
                start, end = line_start, end + 1
    else:
        head = source[:start].rstrip()
        if head.endswith(","):
            start = len(head) - 1
    return source[:start] + source[end:]


def _quote(name: str) -> str:
    return repr(name)


def _check_name(name) -> str:
    if not isinstance(name, str) or not name.strip():
        raise ValueError("The port needs a name.")
    name = name.strip()
    if not _NAME_RE.match(name):
        raise ValueError(
            f"'{name}' can't be a port name: start with a letter or underscore, then "
            "letters, digits, underscores or hyphens."
        )
    return name


def _check_size(size) -> int | None:
    if size is None or size == "":
        return None
    try:
        value = int(size)
    except (TypeError, ValueError):
        raise ValueError(f"The size must be a whole number, not '{size}'.") from None
    if value != size and str(value) != str(size).strip():
        raise ValueError(f"The size must be a whole number, not '{size}'.")
    if not 1 <= value <= _MAX_SIZE:
        raise ValueError(f"The size must be between 1 and {_MAX_SIZE:,}.")
    return value


def _port_size(port: dict) -> int:
    shape = list(port.get("shape") or [])
    if len(shape) > 1:
        raise ValueError(
            f"The input port '{port.get('name')}' has a shape of {shape}, more than one "
            "dimension, so its size can't be written here. Edit input_shapes in the code."
        )
    return int(shape[0]) if shape else 1


def _find(source: str, var: str):
    tree = _parse(source)
    call = _declaration(tree, var)
    if call is None:
        raise ValueError(
            f"Couldn't find where '{var}' is made in the code. Ports can be added only to a "
            f"mechanism assigned to a variable, like `{var} = pnl.TransferMechanism(...)`."
        )
    return call


def add_port(source: str, changes: dict) -> str:
    """Write a new port into a mechanism's constructor (#656).

    ``changes``: ``var_name`` (the mechanism's variable), ``port_kind``
    (``input``, ``output``, ``control`` or ``gating``), ``name``, an optional
    ``size`` (input ports only) and ``existing``: the mechanism's current ports
    of that kind as ``[{name, shape}]``, in order, as the page shows them
    (needed when the code doesn't write the list, so they are kept).
    """
    var = changes.get("var_name")
    if not isinstance(var, str) or not _NAME_RE.match(var):
        raise ValueError(f"'{var}' is not a mechanism variable.")
    kind = changes.get("port_kind")
    if kind not in PORT_KWARGS:
        raise ValueError(f"Unknown kind of port: {kind}")
    word = KIND_WORDS[kind]
    name = _check_name(changes.get("name"))
    size = _check_size(changes.get("size"))
    if size is not None and kind != "input":
        raise ValueError(f"A size is set only for an input port; a {word}'s size follows the mechanism.")
    existing = list(changes.get("existing") or [])
    existing_names = [str(p.get("name")) for p in existing]

    call = _find(source, var)
    kw = _keyword(call, PORT_KWARGS[kind])
    declared = []
    if kw is not None:
        if not isinstance(kw.value, (ast.List, ast.Tuple)):
            raise ValueError(
                f"'{var}' gets its {word}s from `{kw.arg}={ast.unparse(kw.value)}`, not a list "
                "written in its constructor, so a port can't be added here. Edit the code."
            )
        declared = [n for n in (_entry_name(e) for e in kw.value.elts) if n]
    if name in existing_names or name in declared:
        article = "an" if word[0] in "aeiou" else "a"
        raise ValueError(f"'{var}' already has {article} {word} named '{name}'.")

    if kind == "input":
        source = _write_input_size(source, call, var, kw, existing, size)
        call = _find(source, var)
        kw = _keyword(call, PORT_KWARGS[kind])

    if kw is not None:
        elts = kw.value.elts
        if elts:
            # After the last entry: keeps the list's own layout.
            end = _offset(source, elts[-1].end_lineno, elts[-1].end_col_offset)
            return source[:end] + f", {_quote(name)}" + source[end:]
        close = _offset(source, kw.value.end_lineno, kw.value.end_col_offset) - 1
        return source[:close] + _quote(name) + source[close:]

    # The code doesn't write the list: write it, current ports first.
    entries = ", ".join(_quote(n) for n in existing_names + [name])
    return _add_keyword(source, call, PORT_KWARGS[kind][0], f"[{entries}]")


def _write_input_size(source, call, var, ports_kw, existing, size) -> str:
    """Give the new input port its size in ``input_shapes``: one entry per
    input port. Returns the source with it written (or as it was when no
    entry is needed)."""
    if _keyword(call, ("default_variable",)) is not None:
        raise ValueError(
            f"'{var}' sets its input with default_variable=, so an input port can't be added "
            "here: a new port needs its own entry there. Edit the code."
        )
    shapes_kw = _keyword(call, ("input_shapes", "size"))
    new_size = size or 1
    count = len(ports_kw.value.elts) if ports_kw is not None else len(existing)
    if shapes_kw is None:
        sizes = [_port_size(p) for p in existing] if ports_kw is None else []
        if size is None and all(s == 1 for s in sizes):
            return source  # every port is the default size, 1
        if ports_kw is not None:
            if len(existing) != count:
                raise ValueError(
                    f"Couldn't match '{var}'s input ports to its code, so the new port's size "
                    "can't be written. Edit input_shapes in the code."
                )
            sizes = [_port_size(p) for p in existing]
        return _add_keyword(source, call, "input_shapes", repr(sizes + [new_size]))
    value = shapes_kw.value
    if isinstance(value, (ast.List, ast.Tuple)) and all(
        isinstance(e, ast.Constant) and isinstance(e.value, int) for e in value.elts
    ):
        if len(value.elts) == count:
            return _replace(source, value, repr([e.value for e in value.elts] + [new_size]))
        if len(value.elts) == 1 and count == 1:
            return _replace(source, value, repr([value.elts[0].value, new_size]))
    if isinstance(value, ast.Constant) and isinstance(value.value, int) and count <= 1:
        return _replace(source, value, repr([value.value, new_size]))
    raise ValueError(
        f"'{var}' sets its input sizes with `{shapes_kw.arg}={ast.unparse(value)}`, which doesn't "
        "give one size per input port, so the new port's size can't be written. Edit the code."
    )


def remove_port(source: str, changes: dict) -> str:
    """Take a port the code declares out of a mechanism's constructor (#656).

    ``changes``: ``var_name``, ``port_kind`` and ``name``. An input port's
    entry in ``input_shapes`` goes with it, when that list has one entry per
    port. When the list empties, the argument goes, and the mechanism gets
    its default ports back.
    """
    var = changes.get("var_name")
    if not isinstance(var, str) or not _NAME_RE.match(var):
        raise ValueError(f"'{var}' is not a mechanism variable.")
    kind = changes.get("port_kind")
    if kind not in PORT_KWARGS:
        raise ValueError(f"Unknown kind of port: {kind}")
    word = KIND_WORDS[kind]
    name = changes.get("name")

    call = _find(source, var)
    kw = _keyword(call, PORT_KWARGS[kind])
    index = None
    if kw is not None and isinstance(kw.value, (ast.List, ast.Tuple)):
        index = next((i for i, e in enumerate(kw.value.elts) if _entry_name(e) == name), None)
    if index is None:
        raise ValueError(
            f"'{name}' isn't one of the {word}s written in '{var}'s code, so it can't be removed "
            "here: it's one of the mechanism's own."
        )
    count = len(kw.value.elts)

    # input_shapes first (it may come after input_ports, so offsets hold
    # only when the later edit is made first).
    edits = []
    if kind == "input":
        shapes_kw = _keyword(call, ("input_shapes", "size"))
        if shapes_kw is not None and isinstance(shapes_kw.value, (ast.List, ast.Tuple)) and len(shapes_kw.value.elts) == count:
            kept = [ast.get_source_segment(source, e) for i, e in enumerate(shapes_kw.value.elts) if i != index]
            edits.append((shapes_kw, "[" + ", ".join(kept) + "]" if kept else None))
    kept = [e for i, e in enumerate(kw.value.elts) if i != index]
    edits.append((kw, _list_text(source, kw.value, kept) if kept else None))

    for target, text in sorted(edits, key=lambda t: -_span(source, t[0])[0]):
        if text is None:
            source = _remove_keyword(source, call, target)
        else:
            source = _replace(source, target.value, text)
    return source


def _list_text(source: str, lst: ast.expr, kept: list[ast.expr]) -> str:
    """The list with only ``kept`` entries, on one line or one per line as it was."""
    parts = [ast.get_source_segment(source, e) or ast.unparse(e) for e in kept]
    open_, close = ("[", "]") if isinstance(lst, ast.List) else ("(", ")")
    if lst.lineno == lst.end_lineno:
        if open_ == "(" and len(parts) == 1:
            return f"({parts[0]},)"
        return open_ + ", ".join(parts) + close
    first = kept[0]
    line_start = source.rfind("\n", 0, _offset(source, first.lineno, first.col_offset)) + 1
    indent = source[line_start : _offset(source, first.lineno, first.col_offset)]
    if indent.strip():
        return open_ + ", ".join(parts) + close
    closing_indent = indent[:-4] if len(indent) >= 4 else ""
    return open_ + "\n" + "".join(f"{indent}{p},\n" for p in parts) + closing_indent + close
