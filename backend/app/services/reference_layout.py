"""Say when a reference model's saved layout is older than the bundled one (#524).

A Reference Model ships a curated layout (``reference_models/<name>.pnlview.json``).
Opening it seeds the working copy's layout only when it has none (#1008), and
the same model opened from the PsyNeuLink Library (declared as that Reference
Model) keeps its layout beside the Library file. Either way the user's saved
layout is kept, which is right, but when PsyNeuView later ships an updated
curated layout nobody could tell that what they see is an older arrangement.

:func:`check` answers whether to say so: the model's saved default layout
places things differently from the bundled one, the bundled one is newer than
the saved one, and the user hasn't already answered for this bundled layout.
:func:`answer` records the answer: ``keep`` (nothing changes, and the question
isn't asked again until the bundled layout changes) or ``use`` (the user's
layout is kept as a named layout, ``Mine-<date>``, and the bundled one becomes
the default). Nothing changes without the user's say.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

from app.services.layout import sidecar_path
from app.services.sidecar_index import DEFAULT_NAME, is_valid_variant_name, list_sidecars

#: The parts of a layout that place things; the viewport and settings aren't compared.
PLACEMENT_KEYS = ("positions", "flatPositions", "portPositions", "edgeRoutes", "flatEdgeRoutes")
#: Carried from the user's layout into the bundled one on ``use``: not placement.
CARRIED_KEYS = ("editLock", "valueViews")

ANSWERS_FILE = ".reference-layouts.json"


def _read(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def _placement(layout: dict) -> dict:
    return {k: layout[k] for k in PLACEMENT_KEYS if layout.get(k)}


def _digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _answers(answers_dir: Path) -> dict:
    data = _read(answers_dir / ANSWERS_FILE)
    return data if isinstance(data, dict) else {}


def _record(answers_dir: Path, key: str, digest: str) -> None:
    answers = _answers(answers_dir)
    answers[key] = digest
    answers_dir.mkdir(parents=True, exist_ok=True)
    (answers_dir / ANSWERS_FILE).write_text(json.dumps(answers, indent=2, sort_keys=True) + "\n")


def check(model_path: str, bundled: Path, answers_dir: Path) -> dict | None:
    """``{"savedAt": ISO time, "savedFile": path}`` when the model's saved
    layout is older than, and differs from, the bundled ``bundled`` layout and
    the user hasn't answered for it; otherwise None. Never raises."""
    try:
        if not bundled.is_file():
            return None
        active = list_sidecars(model_path).get("activeLayout")
        if active not in (None, DEFAULT_NAME):
            return None  # the user picked a named layout on purpose
        saved = sidecar_path(model_path)
        if not saved.is_file():
            return None
        mine, theirs = _read(saved), _read(bundled)
        if mine is None or theirs is None or _placement(mine) == _placement(theirs):
            return None
        answered = _answers(answers_dir).get(str(saved))
        digest = _digest(bundled)
        if answered == digest:
            return None
        # Never answered: ask only when the bundled layout is the newer one.
        # A layout the user saved after it shipped is their own choice.
        if answered is None and bundled.stat().st_mtime <= saved.stat().st_mtime:
            return None
        saved_at = datetime.fromtimestamp(saved.stat().st_mtime, tz=timezone.utc)
        return {"savedAt": saved_at.isoformat(), "savedFile": str(saved)}
    except Exception:  # noqa: BLE001 — a notice must never fail an open
        return None


def seed(model_path: str, bundled: Path) -> bool:
    """Give the model the bundled layout when it has no layout of its own
    (#860): no default layout and no named one. A Library model declared as a
    Reference Model then opens as the Reference Model does (#1008) rather than
    in the automatic layout. True if it was given one. Never raises."""
    try:
        if not bundled.is_file():
            return False
        saved = sidecar_path(model_path)
        if saved.exists():
            return False
        sidecars = list_sidecars(model_path)
        if any(not e.get("missing") for e in sidecars.get("layouts", []) if e.get("name") != DEFAULT_NAME):
            return False  # the user has layouts of their own, by name
        theirs = _read(bundled)
        if theirs is None:
            return False
        theirs.pop("name", None)
        saved.parent.mkdir(parents=True, exist_ok=True)
        saved.write_text(json.dumps(theirs, indent=2) + "\n")
        return True
    except Exception:  # noqa: BLE001 — seeding must never fail an open
        return False


def _backup_name(model_path: str, saved: Path) -> str:
    day = datetime.fromtimestamp(saved.stat().st_mtime).strftime("%Y-%m-%d")
    base = f"Mine-{day}"
    name, n = base, 2
    while sidecar_path(model_path, name).exists():
        name, n = f"{base}-{n}", n + 1
    return name if is_valid_variant_name(name) else "Mine"


def answer(model_path: str, bundled: Path, answers_dir: Path, choice: str) -> dict:
    """Record ``keep`` or apply ``use``; returns ``{"kept": name}`` for ``use``
    (the named layout that now holds the user's arrangement)."""
    saved = sidecar_path(model_path)
    if choice not in ("keep", "use"):
        raise ValueError(f"unknown choice: {choice}")
    if not bundled.is_file() or not saved.is_file():
        raise FileNotFoundError("no saved or bundled layout")
    digest = _digest(bundled)
    if choice == "keep":
        _record(answers_dir, str(saved), digest)
        return {}
    mine = _read(saved) or {}
    kept = _backup_name(model_path, saved)
    backup = sidecar_path(model_path, kept)
    backup.parent.mkdir(parents=True, exist_ok=True)
    backup.write_text(json.dumps({**mine, "name": kept}, indent=2) + "\n")
    theirs = _read(bundled) or {}
    theirs.pop("name", None)
    for k in CARRIED_KEYS:
        if k in mine:
            theirs[k] = mine[k]
    saved.write_text(json.dumps(theirs, indent=2) + "\n")
    _record(answers_dir, str(saved), digest)
    return {"kept": kept}
