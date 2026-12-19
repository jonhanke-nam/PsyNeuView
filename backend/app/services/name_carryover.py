"""Carry a renamed node's saved layout and element names over to its new name (#632).

A node has two names: the Python variable (``color_input_layer``) and the
PsyNeuLink name (``name='COLOR INPUT'``) the graph shows. Renaming one, from the
Inspector or by editing the code, changes only the PsyNeuLink name.

Most saved per-node settings are keyed by the variable and need nothing. Some
are keyed by the shown name and would quietly stop applying:

* layout files (``.pnlview.json``, every named layout): an arrow's hand-drawn
  shape (keyed by the names at its two ends), a node's value view, and a
  position saved under the name rather than the variable;
* element-name files (``.elements.yaml``, every named variant): a node entry
  written under its shown name.

This finds which names changed by reading the ``name=`` of each declaration in
the old and the new source, and rewrites those keys. Keys equal to the node's
variable are left alone, since lookups try the variable first.
"""

from __future__ import annotations

import ast
import json
from pathlib import Path

import yaml

from app.services import sidecar_index
from app.services.file_writer import write_text_atomically


def declared_names(source: str) -> dict[str, str]:
    """``{variable: name}`` for each top-level ``var = Something(..., name='...')``."""
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return {}
    names: dict[str, str] = {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assign) or len(node.targets) != 1:
            continue
        target, call = node.targets[0], node.value
        if not isinstance(target, ast.Name) or not isinstance(call, ast.Call):
            continue
        for kw in call.keywords:
            if kw.arg == "name" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                names[target.id] = kw.value.value
    return names


# The last non-empty name of each variable, per model file. Renaming in the
# code editor passes through a half-typed name on the way (``name=''``, then
# ``'H'``, ``'HU'``...), and each save is a step; remembering the last real
# name lets the steps chain, so ``'COLOR INPUT'`` -> ``''`` -> ``'HUE'`` still
# carries the settings from ``COLOR INPUT`` to ``HUE``.
_last_names: dict[str, dict[str, str]] = {}


def renamed_nodes(old_names: dict[str, str], new_source: str) -> dict[str, tuple[str, str]]:
    """``{variable: (old name, new name)}`` for each declaration whose name changed.

    An empty name (typed half-way) is not a rename: nothing is carried to it.
    """
    after = declared_names(new_source)
    return {
        var: (old_names[var], after[var])
        for var in old_names.keys() & after.keys()
        if old_names[var] and after[var] and old_names[var] != after[var]
    }


def carry_over_edit(model_path: str, old_source: str, new_source: str) -> list[str]:
    """After ``model_path`` changed from ``old_source`` to ``new_source``, carry
    each renamed node's saved settings to its new name. Returns the files changed."""
    key = str(Path(model_path).resolve())
    known = dict(_last_names.get(key, {}))
    known.update({v: n for v, n in declared_names(old_source).items() if n})
    renames = renamed_nodes(known, new_source)
    known.update({v: n for v, n in declared_names(new_source).items() if n})
    _last_names[key] = known
    return carry_over(model_path, renames)


def carry_over(model_path: str, renames: dict[str, tuple[str, str]]) -> list[str]:
    """Rewrite the model's layout and element-name files for ``renames``.

    Returns the files changed. Never raises: a sidecar that can't be read or
    written is left as it is, and the rename itself has already happened.
    """
    if not renames:
        return []
    by_old = {old: (new, var) for var, (old, new) in renames.items()}
    changed: list[str] = []
    for entries, rewrite in (
        (_safe(sidecar_index.list_layouts, model_path), _rewrite_layout),
        (_safe(sidecar_index.list_settings, model_path), _rewrite_elements),
    ):
        for entry in entries:
            if entry.get("missing") or not entry.get("file"):
                continue
            path = sidecar_index._resolved_path(model_path, entry["file"])
            try:
                if path.exists() and rewrite(path, by_old):
                    changed.append(path.name)
            except (OSError, ValueError, yaml.YAMLError):
                continue
    return changed


def _safe(lister, model_path: str) -> list[dict]:
    try:
        return lister(model_path)
    except Exception:  # noqa: BLE001 — a broken index never blocks a rename
        return []


def _rekey(mapping: dict, by_old: dict[str, tuple[str, str]]) -> bool:
    """Rename keys that are an old shown name (not also the variable), in place."""
    hits = [k for k in mapping if k in by_old and k != by_old[k][1] and by_old[k][0] not in mapping]
    if not hits:
        return False
    items = [(by_old[k][0] if k in hits else k, v) for k, v in mapping.items()]
    mapping.clear()
    mapping.update(items)
    return True


def _rekey_routes(routes: dict, by_old: dict[str, tuple[str, str]]) -> bool:
    """Route keys are ``source|sourceHandle|target|targetHandle`` by shown name."""
    items, hit = [], False
    for key, value in routes.items():
        parts = key.split("|")
        if len(parts) == 4:
            for i in (0, 2):
                if parts[i] in by_old:
                    parts[i] = by_old[parts[i]][0]
                    hit = True
        items.append(("|".join(parts), value))
    if hit:
        routes.clear()
        routes.update(items)
    return hit


def _rewrite_layout(path: Path, by_old: dict[str, tuple[str, str]]) -> bool:
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        return False
    hit = False
    for key in ("positions", "flatPositions"):
        if isinstance(data.get(key), dict):
            hit = _rekey(data[key], by_old) or hit
    for key in ("valueViews", "nearLabels"):
        if isinstance(data.get(key), dict):
            # Keyed by shown name only, so the variable rule doesn't apply.
            plain = {old: (new, None) for old, (new, _var) in by_old.items()}
            hit = _rekey(data[key], plain) or hit
    for key in ("edgeRoutes", "flatEdgeRoutes"):
        if isinstance(data.get(key), dict):
            hit = _rekey_routes(data[key], by_old) or hit
    if hit:
        write_text_atomically(path, json.dumps(data, indent=2) + "\n")
    return hit


def _rewrite_elements(path: Path, by_old: dict[str, tuple[str, str]]) -> bool:
    text = path.read_text()
    data = yaml.safe_load(text)
    if not isinstance(data, dict) or not _rekey(data, by_old):
        return False
    # Keep the file's opening comment; yaml drops comments.
    lines = text.splitlines()
    head = []
    for line in lines:
        if not line.startswith("#") and line.strip():
            break
        head.append(line)
    header = "\n".join(head).rstrip()
    body = yaml.safe_dump(data, sort_keys=False, default_flow_style=False)
    write_text_atomically(path, (header + "\n\n" if header else "") + body)
    return True
