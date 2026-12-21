"""Saving a model's Library layout, for PsyNeuView's developers (#913).

A Reference Model (and a Library model declared as one) ships an arrangement
of its own, the *Library layout*: ``backend/reference_models/<name>.pnlview.json``
in PsyNeuView's own code. Custom ▾ ▸ Save as this model's Library layout… (a
Developer mode action) writes the arrangement on screen into that file, in
the checkout PsyNeuView is running from; a developer then commits it in a
pull request. Each view has its own: saved in the nested view it is the
file's ``positions``, in the inline view (nested compositions drawn open, the
default for nested models) its ``flatPositions`` (#719, #976), and saving one
leaves the other as it is. It never writes into a PsyNeuLink download or clone, and is
refused when PsyNeuView isn't running from a checkout (the installed app).

The layout it replaces is added to ``previous-layouts.json`` beside it, so a
user who still has the old one untouched is offered the new one
("Use the updated layout?", #524, #861).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from app.services.reference_layout import PLACEMENT_KEYS, PREVIOUS_FILE

NOT_A_CHECKOUT = (
    "PsyNeuView isn't running from a checkout of its code (for example, the installed app), "
    "so the layouts it ships can't be changed here"
)


def repo_relative(path: Path) -> str:
    """``path`` as it is named in PsyNeuView's repository (backend/reference_models/…)."""
    parts = path.resolve().parts
    return "/".join(parts[parts.index("backend"):]) if "backend" in parts else str(path)


def checkout_problem(reference_dir: Path) -> str | None:
    """Why the shipped layouts in ``reference_dir`` can't be written, or None:
    they can when PsyNeuView runs from a git checkout and the folder is writable."""
    root = reference_dir.resolve().parent.parent
    if not (root / ".git").exists():
        return NOT_A_CHECKOUT
    if not os.access(reference_dir, os.W_OK):
        return f"The folder {repo_relative(reference_dir)} can't be written to"
    return None


def status(bundled: Path | None) -> dict:
    """What Custom ▾ needs to know: whether the model has a Library layout,
    its file, and whether (or why not) it can be saved here."""
    if bundled is None or not bundled.is_file():
        return {"shipped": False, "file": None, "canSave": False, "reason": "This model has no Library layout"}
    problem = checkout_problem(bundled.parent)
    return {"shipped": True, "file": repo_relative(bundled), "canSave": problem is None, "reason": problem}


def _dump(data: object) -> str:
    return json.dumps(data, indent=2) + "\n"


#: What each view's Library layout is made of (#719, #976): the nested view's
#: positions and lines, and the inline view's (nested compositions drawn open).
VIEW_KEYS = {
    "nested": ("positions", "edgeRoutes", "portPositions"),
    "inline": ("flatPositions", "flatEdgeRoutes"),
}


def save(bundled: Path, positions: dict[str, dict[str, float]], view: str = "nested") -> dict:
    """Write ``positions`` as the Library layout of ``view`` ("nested", or
    "inline" for the view that draws nested compositions open, kept as
    ``flatPositions``, #976) in ``bundled``. The other view's layout is kept
    as it is. The placement it replaces goes into ``previous-layouts.json``.
    Raises PermissionError when the file can't be written here, ValueError
    for bad positions or an unknown view."""
    problem = checkout_problem(bundled.parent)
    if problem:
        raise PermissionError(problem)
    if view not in VIEW_KEYS:
        raise ValueError(f"Unknown view: {view}")
    if not positions or not all(
        isinstance(p, dict) and isinstance(p.get("x"), (int, float)) and isinstance(p.get("y"), (int, float))
        for p in positions.values()
    ):
        raise ValueError("Every node needs a position")
    old = json.loads(bundled.read_text()) if bundled.is_file() else {"version": 1}
    key, *dropped = VIEW_KEYS[view]
    new = {**old, key: {k: {"x": round(v["x"]), "y": round(v["y"])} for k, v in positions.items()}}
    # This view's screen-only placement (its lines, its ports) no longer
    # matches the nodes, so it goes with the old positions. The other view's stays.
    for k in dropped:
        new.pop(k, None)
    placement = {k: old[k] for k in PLACEMENT_KEYS if old.get(k)}
    recorded = False
    if placement and placement != {k: new[k] for k in PLACEMENT_KEYS if new.get(k)}:
        previous_file = bundled.parent / PREVIOUS_FILE
        previous = json.loads(previous_file.read_text()) if previous_file.is_file() else {}
        name = bundled.name.split(".", 1)[0]
        earlier = previous.setdefault(name, [])
        if placement not in earlier:
            earlier.append(placement)
            previous_file.write_text(_dump(previous))
            recorded = True
    bundled.write_text(_dump(new))
    return {"file": repo_relative(bundled), "previousRecorded": recorded}
