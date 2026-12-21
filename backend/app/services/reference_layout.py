"""Say when a reference model's saved layout is older than the bundled one (#524).

A Reference Model ships a curated layout (``reference_models/<name>.pnlview.json``).
Opening it seeds the working copy's layout only when it has none (#1008), and
the same model opened from the PsyNeuLink Library (declared as that Reference
Model) keeps its layout beside the Library file. Either way the user's saved
layout is kept, which is right, but when PsyNeuView later ships an updated
curated layout nobody could tell that what they see is an older arrangement.

It goes by contents, never by file dates (#861): a copy in the app is dated
when it was built, so a date says nothing about whether the layout changed.
Each reference layout has a *fingerprint*, a digest of the parts that place
things. One is kept for each saved layout (in the answers file) when the
reference layout is given to it, or the user answers for it.

:func:`check` answers whether to say so: the model's saved default layout
places things differently from the bundled one, and either

- the fingerprint kept for it is of another reference layout than the one
  shipped now (the reference changed since the user had or answered for it), or
- none is kept, and the saved layout is an earlier shipped reference layout,
  untouched (``previous-layouts.json``; a layout of the user's own is their
  choice, and is not questioned).

:func:`answer` records the answer for the reference layout the user was shown
(its fingerprint comes back with the answer, so a layout save in between
doesn't matter): ``keep`` (nothing changes, and the question isn't asked again
until the bundled layout changes) or ``use`` (the user's layout is kept as a
named layout, ``Mine-<date>``, and the bundled one becomes the default).
Nothing changes without the user's say.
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
CARRIED_KEYS = ("editLock", "valueViews", "nearLabels", "automaticStyle")

ANSWERS_FILE = ".reference-layouts.json"
#: Earlier shipped reference layouts, by model, beside the bundled ones: when
#: a bundled layout changes, add the one it replaces here.
PREVIOUS_FILE = "previous-layouts.json"


class StaleOffer(Exception):
    """The reference layout changed since the user was asked about it."""


def _read(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def _placement(layout: dict) -> dict:
    return {k: layout[k] for k in PLACEMENT_KEYS if layout.get(k)}


def _digest(path: Path) -> str:
    """The file's bytes: how answers were recorded before #861."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def fingerprint(layout: dict) -> str:
    """A digest of what places things in ``layout``: its contents, not its file."""
    return hashlib.sha256(json.dumps(_placement(layout), sort_keys=True).encode()).hexdigest()


def _model_name(bundled: Path) -> str:
    return bundled.name.split(".", 1)[0]


def _previous(bundled: Path) -> list[dict]:
    data = _read(bundled.parent / PREVIOUS_FILE)
    found = data.get(_model_name(bundled)) if isinstance(data, dict) else None
    return [p for p in found if isinstance(p, dict)] if isinstance(found, list) else []


def _seen(recorded: str | None, bundled: Path, theirs: dict) -> bool:
    """Whether the recorded fingerprint is of the bundled layout as it is now
    (or, recorded before #861, of its file's bytes)."""
    return recorded is not None and recorded in (fingerprint(theirs), _digest(bundled))


def _answers(answers_dir: Path) -> dict:
    data = _read(answers_dir / ANSWERS_FILE)
    return data if isinstance(data, dict) else {}


def _record(answers_dir: Path, key: str, digest: str) -> None:
    answers = _answers(answers_dir)
    answers[key] = digest
    answers_dir.mkdir(parents=True, exist_ok=True)
    (answers_dir / ANSWERS_FILE).write_text(json.dumps(answers, indent=2, sort_keys=True) + "\n")


def check(model_path: str, bundled: Path, answers_dir: Path) -> dict | None:
    """``{"savedAt": ISO time, "savedFile": path, "reference": fingerprint}``
    when the bundled ``bundled`` layout should be offered in place of the
    model's saved one (see the module's docstring); otherwise None. Never
    raises."""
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
        recorded = _answers(answers_dir).get(str(saved))
        if _seen(recorded, bundled, theirs):
            return None
        if recorded is None and not any(_placement(mine) == _placement(p) for p in _previous(bundled)):
            return None  # a layout of the user's own
        saved_at = datetime.fromtimestamp(saved.stat().st_mtime, tz=timezone.utc)
        return {"savedAt": saved_at.isoformat(), "savedFile": str(saved), "reference": fingerprint(theirs)}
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


def record(model_path: str, bundled: Path, answers_dir: Path) -> None:
    """Keep the bundled layout's fingerprint for the model's saved layout: it
    was just given the bundled one (#861). Never raises."""
    try:
        theirs = _read(bundled)
        if theirs is not None:
            _record(answers_dir, str(sidecar_path(model_path)), fingerprint(theirs))
    except Exception:  # noqa: BLE001 — bookkeeping must never fail an open
        return


def _backup_name(model_path: str, saved: Path) -> str:
    day = datetime.fromtimestamp(saved.stat().st_mtime).strftime("%Y-%m-%d")
    base = f"Mine-{day}"
    name, n = base, 2
    while sidecar_path(model_path, name).exists():
        name, n = f"{base}-{n}", n + 1
    return name if is_valid_variant_name(name) else "Mine"


def answer(model_path: str, bundled: Path, answers_dir: Path, choice: str, reference: str | None = None) -> dict:
    """Record ``keep`` or apply ``use``; returns ``{"kept": name}`` for ``use``
    (the named layout that now holds the user's arrangement).

    ``reference`` is the fingerprint the offer carried: the answer is for that
    reference layout, whatever was saved since. :class:`StaleOffer` if the
    bundled layout is no longer that one."""
    saved = sidecar_path(model_path)
    if choice not in ("keep", "use"):
        raise ValueError(f"unknown choice: {choice}")
    if not bundled.is_file():
        raise FileNotFoundError("no reference layout")
    theirs = _read(bundled) or {}
    if reference is not None and reference != fingerprint(theirs):
        raise StaleOffer("The reference layout has changed again since you were asked. Open the model again to see it.")
    digest = fingerprint(theirs)
    if choice == "keep":
        _record(answers_dir, str(saved), digest)
        return {}
    mine = (_read(saved) or {}) if saved.is_file() else {}
    kept = None
    if saved.is_file():
        kept = _backup_name(model_path, saved)
        backup = sidecar_path(model_path, kept)
        backup.parent.mkdir(parents=True, exist_ok=True)
        backup.write_text(json.dumps({**mine, "name": kept}, indent=2) + "\n")
    theirs.pop("name", None)
    for k in CARRIED_KEYS:
        if k in mine:
            theirs[k] = mine[k]
    saved.parent.mkdir(parents=True, exist_ok=True)
    saved.write_text(json.dumps(theirs, indent=2) + "\n")
    _record(answers_dir, str(saved), digest)
    return {"kept": kept}
