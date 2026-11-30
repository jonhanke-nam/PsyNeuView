"""Write a node's PsyNeuLink labels back into the model code (#459, step 4).

The Inspector edits a node's input or output labels as a whole set per kind:
one group per port, each a list of ``{label, value}``. This module writes that
set into the node's constructor in PsyNeuLink's own format::

    params={pnl.INPUT_LABELS_DICT: {'red': [1, 0, 0], ...}}

keeping the form the user already wrote:

* **The port-0 shorthand** (``{label: value}``) stays the shorthand while only
  port 0 has labels. When another port gets labels too, the dictionary turns
  into one entry per port, keyed by port name, and the returned note says so.
* **Per-port keys** (``{port name or index: {label: value}}``) keep each
  port's key as it was written (a name stays a name, an index an index); a
  port that gets labels for the first time is keyed by its name.
* Labels set with the constructor argument (``input_labels=`` /
  ``output_labels=``) are edited there.

**Output labels are written as the port-0 shorthand only.** PsyNeuLink fails on
a per-port ``OUTPUT_LABELS_DICT`` unless each port has exactly two labels (it
unpacks each port's labels as if they were key and value pairs; reported
upstream in the #459 study), so labels for another output port are refused
with that explanation, and a per-port dictionary for port 0 is rewritten as
the shorthand, which PsyNeuLink reads correctly.

Other ``params`` entries are kept. Removing a kind's last label removes its
entry, and ``params=`` too when nothing else is left in it. The ``pnl.`` prefix
follows the declaration's own (``from psyneulink import *`` writes the bare
``INPUT_LABELS_DICT``). Every write goes through ``write_generated_source``,
which refuses to write code that does not parse.
"""

from __future__ import annotations

import ast
import re
from dataclasses import dataclass
from numbers import Number
from pathlib import Path
from typing import Any

from app.services.file_writer import (
    _CTOR,
    _ctor_prefix,
    _find_closing_paren,
    _insert_param,
    _remove_direct_param,
    write_generated_source,
)

KINDS = ("input", "output")
_LABEL_RE = re.compile(r"\S")

OUTPUT_PER_PORT_REFUSED = (
    "Output labels can be written for the first output port only, for now. "
    "PsyNeuLink fails on output labels given per port unless each port has "
    "exactly two labels (an upstream bug, noted in #459); until that is fixed, "
    "PsyNeuView writes output labels as the port-0 shorthand."
)


@dataclass
class _Found:
    """Where a kind's labels live in a declaration, as offsets into the block."""

    start: int  # the value's first character
    end: int  # one past its last
    value: ast.expr
    via_argument: bool  # input_labels= rather than params={...}
    key_start: int = 0  # the params entry's key (for removal)
    params: ast.Dict | None = None


def _dict_key_name(kind: str) -> str:
    return f"{kind.upper()}_LABELS_DICT"


def _is_labels_key(node: ast.expr | None, kind: str) -> bool:
    name = _dict_key_name(kind)
    if isinstance(node, ast.Attribute):
        return node.attr == name
    if isinstance(node, ast.Name):
        return node.id == name
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value == f"{kind}_labels_dict"
    return False


class _Positions:
    """Turns AST positions in the parsed declaration into offsets into the block.

    The block is parsed with its first line's indent taken off every line
    (a declaration inside a function is indented), and AST columns count
    UTF-8 bytes, so both are undone here.
    """

    def __init__(self, block: str):
        self.indent = len(block) - len(block.lstrip(" \t"))
        self.lines = block.split("\n")
        self.cut = [self.indent if ln[: self.indent].strip() == "" else 0 for ln in self.lines]
        self.trimmed = [ln[c:] for ln, c in zip(self.lines, self.cut)]
        self.starts = [0]
        for line in self.lines:
            self.starts.append(self.starts[-1] + len(line) + 1)

    def source(self) -> str:
        return "\n".join(self.trimmed)

    def at(self, node: ast.AST, end: bool = False) -> int:
        line = (node.end_lineno if end else node.lineno) - 1
        col = node.end_col_offset if end else node.col_offset
        chars = len(self.trimmed[line].encode("utf-8")[:col].decode("utf-8", errors="ignore"))
        return self.starts[line] + self.cut[line] + chars


def _parse_block(block: str) -> tuple[ast.Call, _Positions]:
    """The declaration's constructor call, and a way to find its parts in the block."""
    pos = _Positions(block)
    stmt = ast.parse(pos.source()).body[0]
    if not isinstance(stmt, ast.Assign) or not isinstance(stmt.value, ast.Call):
        raise ValueError("the declaration is not a constructor call")
    return stmt.value, pos


def _find_labels(call: ast.Call, kind: str, pos: _Positions) -> _Found | None:
    for kw in call.keywords:
        if kw.arg == f"{kind}_labels":
            return _Found(pos.at(kw.value), pos.at(kw.value, True), kw.value, True)
    for kw in call.keywords:
        if kw.arg != "params" or not isinstance(kw.value, ast.Dict):
            continue
        for key, value in zip(kw.value.keys, kw.value.values):
            if _is_labels_key(key, kind):
                return _Found(
                    pos.at(value), pos.at(value, True), value, False,
                    key_start=pos.at(key), params=kw.value,
                )
    return None


def _existing_form(found: _Found | None, port_names: list[str]) -> tuple[str, dict[int, str]]:
    """``(form, {port index: key as written})``; form is none, shorthand or per-port."""
    if found is None or not isinstance(found.value, ast.Dict) or not found.value.keys:
        return "none", {}
    keys: dict[int, str] = {}
    has_plain = False
    for key, value in zip(found.value.keys, found.value.values):
        if not isinstance(value, ast.Dict):
            has_plain = True
            continue
        if isinstance(key, ast.Constant):
            if isinstance(key.value, int) and not isinstance(key.value, bool):
                if 0 <= key.value < len(port_names):
                    keys[key.value] = repr(key.value)
            elif isinstance(key.value, str) and key.value in port_names:
                keys[port_names.index(key.value)] = repr(key.value)
    if has_plain and not keys:
        return "shorthand", {}
    return "per-port", keys


def _number_text(value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, Number):
        raise ValueError(f"a label's value must be numbers, not {value!r}")
    number = float(value)
    if number != number or number in (float("inf"), float("-inf")):
        raise ValueError("a label's value must be finite numbers")
    if number.is_integer() and abs(number) < 1e15:
        return str(int(number))
    return repr(number)


def value_text(value: Any) -> str:
    """A label's value as Python: ``[1, 0, 0]``, nested lists kept."""
    if isinstance(value, (list, tuple)):
        if not value:
            raise ValueError("a label's value can't be empty")
        return "[" + ", ".join(value_text(v) for v in value) + "]"
    return _number_text(value)


def _labels_text(entries: list[dict], indent: str) -> str:
    inner = indent + "    "
    lines = [f"{inner}{entry['label']!r}: {value_text(entry['value'])},\n" for entry in entries]
    return "{\n" + "".join(lines) + indent + "}"


def _check_groups(groups: list[dict], n_ports: int, kind: str) -> list[dict]:
    """Validate and normalise the groups: known ports, named unique labels."""
    out = []
    seen_ports = set()
    for group in groups:
        port = group.get("portIndex")
        if not isinstance(port, int) or isinstance(port, bool) or not 0 <= port < max(n_ports, 1):
            raise ValueError(f"no {kind} port {port!r} on this node")
        if port in seen_ports:
            raise ValueError(f"{kind} port {port} is listed twice")
        seen_ports.add(port)
        labels = group.get("labels") or []
        names = set()
        for entry in labels:
            label = entry.get("label")
            if not isinstance(label, str) or not _LABEL_RE.search(label):
                raise ValueError("a label needs a name")
            if label != label.strip():
                raise ValueError(f"label {label!r} starts or ends with a space")
            if label in names:
                raise ValueError(f"port {port} has two labels called {label!r}")
            names.add(label)
            value_text(entry.get("value"))  # raises on a bad value
        if labels:
            out.append({"portIndex": port, "labels": labels})
    return sorted(out, key=lambda g: g["portIndex"])


def labels_value_text(
    groups: list[dict], kind: str, port_names: list[str], form: str, keys: dict[int, str], indent: str,
) -> tuple[str, str | None]:
    """The dictionary to write, and a note when the form had to change."""
    ports = [g["portIndex"] for g in groups]
    if kind == "output":
        if any(p != 0 for p in ports):
            raise ValueError(OUTPUT_PER_PORT_REFUSED)
        note = None
        if form == "per-port":
            note = (
                "The output labels are now written as the port-0 shorthand "
                "{label: value}: PsyNeuLink fails on output labels given per port "
                "unless each port has exactly two (an upstream bug)."
            )
        return _labels_text(groups[0]["labels"], indent), note
    if ports == [0] and form in ("none", "shorthand"):
        return _labels_text(groups[0]["labels"], indent), None
    note = None
    if form == "shorthand":
        note = (
            "The input labels are now written per port, keyed by port name, "
            "because more than one port has labels; PsyNeuLink applies the "
            "{label: value} shorthand to port 0 only."
        )
    inner = indent + "    "
    lines = []
    for group in groups:
        port = group["portIndex"]
        key = keys.get(port) or repr(port_names[port] if port < len(port_names) else port)
        lines.append(f"{inner}{key}: {_labels_text(group['labels'], inner)},\n")
    return "{\n" + "".join(lines) + indent + "}", note


def _line_indent(block: str, offset: int) -> str:
    line_start = block.rfind("\n", 0, offset) + 1
    line = block[line_start:]
    return line[: len(line) - len(line.lstrip(" \t"))]


def _remove_entry(block: str, found: _Found) -> str:
    """Remove a params entry (key, value and its comma), or the whole params= if it was the only one."""
    assert found.params is not None
    if len(found.params.keys) == 1:
        return _remove_direct_param(block, "params")
    start, end = found.key_start, found.end
    rest = block[end:]
    m = re.match(r"\s*,", rest)
    if m:
        end += m.end()
    else:  # last entry: take the comma before it instead
        before = block[:start].rstrip()
        if before.endswith(","):
            start = len(before) - 1
    # Drop the line too when the entry had it to itself.
    line_start = block.rfind("\n", 0, start) + 1
    line_end = block.find("\n", end)
    if block[line_start:start].strip() == "" and (line_end == -1 or block[end:line_end].strip() == ""):
        start = line_start
        end = line_end + 1 if line_end != -1 else len(block)
    return block[:start] + block[end:]


def _insert_entry(block: str, params: ast.Dict, entry_key: str, kind: str, groups, port_names,
                  pos: _Positions) -> tuple[str, str | None]:
    """Add the labels entry to an existing ``params={...}`` dictionary."""
    close = pos.at(params, True) - 1  # the closing brace
    assert block[close] == "}"
    if not params.keys:
        line_indent = _line_indent(block, close)
        text, note = labels_value_text(groups, kind, port_names, "none", {}, line_indent)
        return block[:close] + f"{entry_key}: {text}" + block[close:], note
    first_key = params.keys[0]
    multiline = params.lineno != (first_key.lineno if first_key is not None else params.lineno)
    if multiline:
        entry_indent = _line_indent(block, pos.at(first_key))
        text, note = labels_value_text(groups, kind, port_names, "none", {}, entry_indent)
        before = block[:close].rstrip()
        sep = "" if before.endswith(",") else ","
        closing_indent = _line_indent(block, close)
        return before + f"{sep}\n{entry_indent}{entry_key}: {text},\n{closing_indent}" + block[close:], note
    line_indent = _line_indent(block, close)
    text, note = labels_value_text(groups, kind, port_names, "none", {}, line_indent)
    before = block[:close].rstrip()
    sep = "" if before.endswith(",") else ","
    return before + f"{sep} {entry_key}: {text}" + block[close:], note


def update_labels_block(block: str, kind: str, groups: list[dict], port_names: list[str]) -> tuple[str, str | None]:
    """Return the declaration block with ``kind``'s labels set to ``groups``, and a note."""
    if kind not in KINDS:
        raise ValueError(f"kind must be 'input' or 'output', got {kind!r}")
    groups = _check_groups(groups, len(port_names), kind)
    call, pos = _parse_block(block)
    found = _find_labels(call, kind, pos)
    form, keys = _existing_form(found, port_names)
    if found is not None and not isinstance(found.value, ast.Dict):
        raise ValueError(
            f"this node's {kind} labels are not written as a dictionary in the code "
            "(a variable, perhaps); edit them in the code instead"
        )
    prefix = _ctor_prefix(block)
    entry_key = f"{prefix}{_dict_key_name(kind)}"

    if not groups:
        if found is None:
            return block, None
        if found.via_argument:
            return _remove_direct_param(block, f"{kind}_labels"), None
        return _remove_entry(block, found), None

    if found is not None:
        text, note = labels_value_text(groups, kind, port_names, form, keys, _line_indent(block, found.start))
        return block[: found.start] + text + block[found.end :], note

    params = next((kw.value for kw in call.keywords if kw.arg == "params"), None)
    if params is not None:
        if not isinstance(params, ast.Dict):
            raise ValueError(
                "this node's params= is not a dictionary in the code (a variable, "
                "perhaps); add the labels there in the code instead"
            )
        return _insert_entry(block, params, entry_key, kind, groups, port_names, pos)

    # No params= yet: add one. _insert_param puts it on its own line at the
    # indentation of the other arguments, so the dictionary is laid out from there.
    lines = block.split("\n")
    arg_indent = ""
    for line in reversed(lines[1:]):
        stripped = line.lstrip()
        if stripped and "=" in stripped and not stripped.startswith("#"):
            arg_indent = line[: len(line) - len(stripped)]
            break
    text, note = labels_value_text(groups, kind, port_names, "none", {}, arg_indent + "    ")
    value = "{\n" + f"{arg_indent}    {entry_key}: {text},\n{arg_indent}}}"
    return _insert_param(block, "params", value), note


def apply_labels_change(
    file_path: str, var_name: str, kind: str, groups: list[dict], port_names: list[str],
) -> tuple[str, str | None]:
    """Write ``var_name``'s ``kind`` labels as ``groups``; return the new source and a note."""
    path = Path(file_path)
    source = path.read_text()
    lines = source.splitlines()
    decl_start = None
    for i, line in enumerate(lines):
        if re.match(rf"^\s*{re.escape(var_name)}\s*=\s*{_CTOR}", line):
            decl_start = i
            break
    if decl_start is None:
        raise ValueError(f"Could not find the declaration of '{var_name}' in {file_path}")
    decl_end = _find_closing_paren(lines, decl_start)
    block = "\n".join(lines[decl_start : decl_end + 1])
    try:
        updated, note = update_labels_block(block, kind, groups, port_names)
    except SyntaxError as e:
        raise ValueError(f"Could not read the declaration of '{var_name}': {e.msg}") from e
    if updated == block:
        return source, note
    new_lines = lines[:decl_start] + updated.split("\n") + lines[decl_end + 1 :]
    updated_source = "\n".join(new_lines)
    if source.endswith("\n") and not updated_source.endswith("\n"):
        updated_source += "\n"
    write_generated_source(path, updated_source, operation=f"write {kind} labels")
    return updated_source, note
