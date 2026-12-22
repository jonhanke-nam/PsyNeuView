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

A Library model opens in Automatic, in show_graph's arrangement, with its
Library layout one click away in Custom ▾ (#985). A shipped file with
``"opensOnLibraryLayout": true`` opens on its Library layout instead: the
switch the Standard layout review (#950) turns on, model by model.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from app.services.layout import sidecar_path
from app.services.reference_layout import PLACEMENT_KEYS, PREVIOUS_FILE, _placement, _previous, _read
from app.services.sidecar_index import DEFAULT_NAME, list_sidecars

#: In a shipped layout file: open the model on its Library layout, in Custom,
#: rather than in Automatic (#985). Off unless the file says so.
OPENS_ON_LIBRARY_LAYOUT = "opensOnLibraryLayout"
#: What the interface calls a model's first layout when PsyNeuView ships it
#: (frontend customLayouts.ts LIBRARY_LAYOUT_NAME).
LIBRARY_LAYOUT_NAME = "Library layout"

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


def opens_on_library_layout(bundled: Path | None) -> bool:
    """Whether the shipped file ``bundled`` asks for its model to open on its
    Library layout (#985). Never raises."""
    data = _read(bundled) if bundled is not None and bundled.is_file() else None
    return isinstance(data, dict) and data.get(OPENS_ON_LIBRARY_LAYOUT) is True


def opens_in_automatic(model_path: str, bundled: Path | None) -> bool:
    """Whether the model opens in Automatic although it has a layout saved
    (#985): the layout in use is its Library layout as shipped (now, or an
    earlier version the user never changed) and the shipped file doesn't ask
    to open on it. A layout of the user's own opens as before. Never raises."""
    try:
        if bundled is None or not bundled.is_file() or opens_on_library_layout(bundled):
            return False
        if list_sidecars(model_path).get("activeLayout") not in (None, DEFAULT_NAME):
            return False  # a named layout, picked on purpose
        mine, theirs = _read(sidecar_path(model_path)), _read(bundled)
        if not isinstance(mine, dict) or not isinstance(theirs, dict) or not _placement(mine):
            return False
        if mine.get("label") not in (None, "", LIBRARY_LAYOUT_NAME):
            return False  # the user gave it a name of their own: theirs now
        return _placement(mine) == _placement(theirs) or any(_placement(mine) == _placement(p) for p in _previous(bundled))
    except Exception:  # noqa: BLE001 — never fails an open
        return False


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
