"""Which model runs reach a file the assistant wrote that nobody has reviewed (#200).

With the experimental assistant on, a model run takes the safe path (a fresh,
single-use worker under the operating-system sandbox) only when it may reach
such a file; every other run stays on the fast path (the warm worker and its
built-model cache). A file is on the safe path from the moment the assistant
writes it until the user approves that exact content (``review.py``).

"Reach" is decided before the model runs, from its text, and errs towards the
safe path:

* the model itself is unreviewed (it is then refused anyway);
* an unreviewed file sits in the model's own folder or below it, where the
  model's helpers live and import from (#494), whether or not it is imported
  by name;
* the model, or a helper it imports from its folder, imports a module name
  an unreviewed file can be imported as (``helper``, ``pkg.helper``), from
  any folder;
* it is an MDF file being imported, which can't be read this way, while any
  unreviewed file exists (#817);
* a string in the model or those helpers names an unreviewed file's path;
* the model or those helpers import or run code by a name or path that
  isn't written out (``importlib.import_module(name)``, ``exec(...)``,
  ``runpy``, ``__import__``) while any unreviewed file exists.

What this can't see: a path or name built at run time from pieces that
don't spell it. The import guard, which runs inside every worker, still
refuses such a file at the moment it would load; "every model run" in
Settings ▸ AI assistant ▸ sandbox puts every run on the safe path for anyone
who wants the stricter rule.
"""

from __future__ import annotations

import ast
import os
from pathlib import Path

#: Calls that load or run code by a name or path given at run time.
_DYNAMIC_CALLS = {"import_module", "__import__", "exec", "eval", "compile", "run_path", "run_module",
                  "spec_from_file_location", "SourceFileLoader", "exec_module", "load_module", "execfile"}

#: How many of the model's own helpers are read, at most.
_MAX_FILES = 200


def _real(p: str) -> str:
    try:
        return os.path.realpath(p)
    except OSError:
        return p


def _module_names(path: str) -> set[str]:
    """Every dotted name ``path`` could be imported as: its stem, and the stem
    with each enclosing folder prefixed (``pkg.helper``, ``a.pkg.helper``)."""
    p = Path(path)
    parts = [p.stem] if p.name != "__init__.py" else []
    names = set()
    if parts:
        names.add(parts[0])
    for parent in p.parents:
        if not parent.name:
            break
        parts.insert(0, parent.name)
        names.add(".".join(parts))
        if len(parts) > 6:
            break
    return names


class _Scan(ast.NodeVisitor):
    def __init__(self):
        self.imports: list[tuple[str, int]] = []  # (name, level)
        self.strings: list[str] = []
        self.dynamic = False

    def visit_Import(self, node):
        for a in node.names:
            self.imports.append((a.name, 0))

    def visit_ImportFrom(self, node):
        base = node.module or ""
        self.imports.append((base, node.level))
        for a in node.names:
            self.imports.append((f"{base}.{a.name}" if base else a.name, node.level))

    def visit_Call(self, node):
        f = node.func
        name = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else ""
        if name in _DYNAMIC_CALLS:
            self.dynamic = True
        self.generic_visit(node)

    def visit_Constant(self, node):
        if isinstance(node.value, str) and 0 < len(node.value) < 4096:
            self.strings.append(node.value)


def _scan(path: str) -> _Scan | None:
    try:
        tree = ast.parse(Path(path).read_text(encoding="utf-8", errors="replace"), path)
    except (OSError, SyntaxError, ValueError):
        return None
    s = _Scan()
    s.visit(tree)
    return s


def _local_file(name: str, level: int, here: str, root: str) -> str | None:
    """The file in the model's folder an import names, if there is one."""
    base = Path(here).parent if level else Path(root)
    for _ in range(max(0, level - 1)):
        base = base.parent
    rel = Path(*name.split(".")) if name else Path()
    for cand in (base / rel.with_suffix(".py"), base / rel / "__init__.py"):
        if cand.is_file():
            return str(cand)
    return None


def reaches(model_path: str, unreviewed: list[str]) -> bool:
    """Whether a run of ``model_path`` may reach any of ``unreviewed`` (real paths)."""
    if not unreviewed:
        return False
    if model_path.lower().endswith((".json", ".yaml", ".yml")):
        return True  # an MDF file: making its script counts as running it (#817)
    model = _real(model_path)
    root = os.path.dirname(model)
    targets = {_real(u) for u in unreviewed}
    if model in targets:
        return True
    root_prefix = root.rstrip(os.sep) + os.sep
    if any(t.startswith(root_prefix) for t in targets):
        return True
    names: set[str] = set()
    for t in targets:
        names |= _module_names(t)
    seen: set[str] = set()
    todo = [model]
    while todo and len(seen) < _MAX_FILES:
        f = todo.pop()
        if f in seen:
            continue
        seen.add(f)
        s = _scan(f)
        if s is None:
            # Can't be read as Python: say it may reach anything.
            return True
        if s.dynamic:
            return True
        for imp, level in s.imports:
            if level == 0 and imp:
                if any(imp == n or imp.startswith(n + ".") or n.startswith(imp + ".") for n in names):
                    return True
            local = _local_file(imp, level, f, root)
            if local is not None:
                todo.append(_real(local))
        for text in s.strings:
            if not (text.endswith(".py") or os.sep in text):
                continue
            cand = _real(os.path.join(os.path.dirname(f), os.path.expanduser(text)))
            if cand in targets or any(cand.rstrip(os.sep) + os.sep == os.path.dirname(t) + os.sep for t in targets):
                return True
    return False
