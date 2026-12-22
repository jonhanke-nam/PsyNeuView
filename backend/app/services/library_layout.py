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

The Library layout is only ever the shipped one (#991): a layout file of the
user's is the Library layout when its positions are a shipped version's (now,
or an earlier one the user never changed) and it has no name of the user's
own. Any other saved positions are the user's own ("My layout" until named),
never called the Library layout. When none of the model's files is the Library
layout, picking it writes one, ``<stem>.Library.pnlview.json``, as shipped:
the user's own files are never changed or moved.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

from app.services.layout import sidecar_path
from app.services.reference_layout import PLACEMENT_KEYS, PREVIOUS_FILE, _placement, _previous, _read
from app.services.sidecar_index import (
    DEFAULT_NAME,
    LAYOUT_SUFFIX,
    is_valid_variant_name,
    list_layouts,
    list_sidecars,
    set_active,
)
from app.services.sidecar_placement import ensure_parent, resolve_path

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


def status(bundled: Path | None, model_path: str | None = None) -> dict:
    """What Custom ▾ needs to know: whether the model has a Library layout,
    its file, and whether (or why not) it can be saved here. With
    ``model_path``, also ``libraryToken``: which of the model's layout files
    is its Library layout (#991), or None when none is."""
    if bundled is None or not bundled.is_file():
        return {"shipped": False, "file": None, "canSave": False, "reason": "This model has no Library layout", "libraryToken": None}
    problem = checkout_problem(bundled.parent)
    return {
        "shipped": True,
        "file": repo_relative(bundled),
        "canSave": problem is None,
        "reason": problem,
        "libraryToken": library_token(model_path, bundled) if model_path else None,
    }


def opens_on_library_layout(bundled: Path | None) -> bool:
    """Whether the shipped file ``bundled`` asks for its model to open on its
    Library layout (#985). Never raises."""
    data = _read(bundled) if bundled is not None and bundled.is_file() else None
    return isinstance(data, dict) and data.get(OPENS_ON_LIBRARY_LAYOUT) is True


def is_shipped(layout: object, bundled: Path) -> bool:
    """Whether the saved ``layout`` is the Library layout as shipped (#985,
    #991): its positions are the shipped file's, or an earlier shipped
    version's the user never changed, and it has no name of the user's own.
    A layout with no positions is not."""
    if not isinstance(layout, dict) or not _placement(layout):
        return False
    if layout.get("label") not in (None, "", LIBRARY_LAYOUT_NAME):
        return False  # the user gave it a name of their own: theirs now
    theirs = _read(bundled)
    if not isinstance(theirs, dict):
        return False
    mine = _placement(layout)
    return mine == _placement(theirs) or any(mine == _placement(p) for p in _previous(bundled))


def _layout_files(model_path: str) -> list[tuple[dict, dict | None]]:
    """The model's layout files that are there: (entry, contents)."""
    return [
        (e, _read(resolve_path(model_path, e["file"])))
        for e in list_layouts(model_path)
        if not e.get("missing")
    ]


def library_token(model_path: str, bundled: Path) -> str | None:
    """The token of the model's layout file that is its Library layout as
    shipped (the default file first), or None. Never raises."""
    try:
        found = [e["token"] for e, data in _layout_files(model_path) if e.get("token") and is_shipped(data, bundled)]
        return DEFAULT_NAME if DEFAULT_NAME in found else (found[0] if found else None)
    except Exception:  # noqa: BLE001 — never fails a menu
        return None


def has_own_layout(model_path: str, bundled: Path) -> bool:
    """Whether the model has a layout of the user's own (#991): saved
    positions that aren't the Library layout as shipped."""
    return any(isinstance(data, dict) and _placement(data) and not is_shipped(data, bundled) for _, data in _layout_files(model_path))


def opens_in_automatic(model_path: str, bundled: Path | None) -> bool:
    """Whether the model opens in Automatic although it has a layout saved
    (#985): it has no layout of the user's own (#991: every saved layout is
    the Library layout as shipped, now or an earlier version the user never
    changed) and the shipped file doesn't ask to open on it. A model with a
    layout of the user's own opens on it, in Custom. Never raises."""
    try:
        if bundled is None or not bundled.is_file() or opens_on_library_layout(bundled):
            return False
        files = _layout_files(model_path)
        if not any(isinstance(data, dict) and _placement(data) for _, data in files):
            return False  # nothing saved yet
        return not has_own_layout(model_path, bundled)
    except Exception:  # noqa: BLE001 — never fails an open
        return False


#: The file a Library layout is written to when none of the model's is it (#991).
LIBRARY_TOKEN = "Library"


def show(model_path: str, bundled: Path) -> dict:
    """Custom ▾ ▸ Library layout (#991): make the model's Library layout, as
    shipped, the one in use. When none of its layout files is the Library
    layout (the default file holds positions of the user's own), it is written
    as shipped to ``<stem>.Library.pnlview.json``; the user's files are never
    changed. Returns the model's layouts, as ``list_sidecars``."""
    token = library_token(model_path, bundled)
    if token is None:
        theirs = _read(bundled)
        if not isinstance(theirs, dict) or not _placement(theirs):
            raise ValueError("The Library layout has no positions")
        stem = Path(model_path).stem
        token, n = LIBRARY_TOKEN, 2
        while resolve_path(model_path, f"{stem}.{token}{LAYOUT_SUFFIX}").exists():
            token, n = f"{LIBRARY_TOKEN}-{n}", n + 1  # a file of that name that isn't it
        if not is_valid_variant_name(token):
            raise ValueError("No file name is free for the Library layout")
        data = {k: v for k, v in theirs.items() if k not in ("name", OPENS_ON_LIBRARY_LAYOUT)}
        data.update({"name": token, "label": LIBRARY_LAYOUT_NAME})
        path = resolve_path(model_path, f"{stem}.{token}{LAYOUT_SUFFIX}")
        ensure_parent(path).write_text(_dump(data))
    entry = next(e for e in list_layouts(model_path) if e.get("token") == token)
    if entry.get("active"):
        return list_sidecars(model_path)
    return set_active(model_path, "layout", entry["name"])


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
