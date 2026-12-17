"""Whether PsyNeuView may write a file that belongs to a PsyNeuLink (#1225, #1305, #815).

The PsyNeuLink library models and examples open in place: the file on screen
*is* a file inside the installed PsyNeuLink. What PsyNeuView may do to it
depends on where that PsyNeuLink came from:

- **GitHub** (a managed clone under the clone root, or a ``git+`` install
  such as "Latest development") and **PyPI** (a regular install, kept
  releases included): never written. Those installs are promised to match
  their source; an edit would silently break that promise. Someone who wants
  to change PsyNeuLink's files uses their own checkout and selects it in
  Settings ▸ Developer.
- **A local checkout** (an editable install anywhere else): the user's own
  repo, and editable by default — choosing it in Settings is the opt-in
  (#1305). Changing the model, or PsyNeuLink itself, and seeing it in
  PsyNeuView is the point of selecting a checkout. A checkout can still be
  *protected* from edits, per checkout, when the user says so.

The same whether that PsyNeuLink is the one in use or not (#815). Its files
can be opened from Recent, or be open while another source is selected: a copy
PsyNeuView downloaded stays read only, and a checkout the user protected stays
protected. A checkout not in use that was never protected is an ordinary
folder, as far as anyone can tell, and is edited like one.

Enforced where every model write happens (``file_writer.write_model_source``),
not only in the UI: a protection the UI alone enforces isn't one.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Literal, Optional, TypedDict
from urllib.parse import unquote

from app.services import app_settings, pnl_releases, settings_info
from app.services.app_config import app_config_path
from app.services.clone_manager import _STATE_DIRNAME, is_managed_path, managed_root_of

# Preferences key: resolved roots of local checkouts the user protected from
# edits (#1305). Absent from the list means editable.
PROTECTED_KEY = "psyneulink_checkouts_protected"

# The older opt-in list (#1225): roots the user allowed edits in back when a
# checkout was protected until they said otherwise. Still read, so a root
# allowed then stays editable; protecting a checkout drops it from here. Edits
# allowed again in a checkout that isn't in use are noted here too (#815), so
# it is still known as a checkout and can be protected again.
ALLOWED_KEY = "psyneulink_checkout_edits_allowed"

Kind = Literal["github", "pypi", "local"]


class PnlOwnership(TypedDict):
    kind: Kind
    root: str
    editable: bool
    message: str


class PsyNeuLinkFileIsProtected(Exception):
    """A write to a file of a PsyNeuLink that isn't allowed."""

    def __init__(self, path: str, ownership: PnlOwnership):
        super().__init__(ownership["message"])
        self.path = path
        self.ownership = ownership


def _active_install() -> Optional[tuple[Kind, Path]]:
    """(kind, root) of the active PsyNeuLink, read fresh from disk."""
    pkg = settings_info.active_psyneulink_package_dir()
    if pkg is None:
        return None
    try:
        dist = settings_info.distribution("psyneulink")
        text = dist.read_text("direct_url.json")
        direct_url = json.loads(text) if text else {}
    except Exception:
        direct_url = {}
    url = direct_url.get("url", "") or ""
    editable = (direct_url.get("dir_info") or {}).get("editable") and url.startswith("file://")
    if not editable:
        # A regular install: its files are the package directory itself.
        # Installed from git (`pip install git+…@devel`, the Setup Wizard's
        # "Latest development version") it is GitHub's code, not PyPI's, and
        # must be called that (#1280). Read-only either way.
        if direct_url.get("vcs_info") or url.startswith("git+") or "github.com" in url:
            return "github", pkg.resolve()
        return "pypi", pkg.resolve()
    root = Path(unquote(url[len("file://"):])).resolve()
    # A managed copy, under the clone root or the read-only one the e2e
    # harness names (#738), is GitHub's code, never the user's checkout.
    return ("github" if is_managed_path(root) else "local"), root


def active_kind() -> Optional[Kind]:
    """Where the active PsyNeuLink came from, or None if none is installed."""
    active = _active_install()
    return active[0] if active else None


def _roots(*keys: str) -> set[str]:
    with app_settings._lock:
        config = app_settings._read_config(app_config_path())
    return {root for key in keys for root in config.get(key, []) or []}


def _local_checkout_editable(root: Path) -> bool:
    """Editable unless protected; a root from the old allow-list stays editable."""
    key = str(root)
    return key not in _roots(PROTECTED_KEY) or key in _roots(ALLOWED_KEY)


def _message(kind: Kind, root: Path, editable: bool, in_use: bool) -> str:
    if kind == "local":
        if editable:
            return f"Editing your PsyNeuLink checkout at {root}: changes are saved to its files."
        return (
            f"This file is part of your PsyNeuLink checkout at {root}, which you've protected "
            "from edits. To change it, allow edits to this checkout: click the model's name in the toolbar."
        )
    source = "GitHub" if kind == "github" else "PyPI"
    if not in_use:
        return (
            f"This file is part of PsyNeuLink from {source}, in a copy that PsyNeuView downloaded "
            f"({root.name}) and isn't using now. PsyNeuView keeps it identical to its source, so it "
            "can't be edited here. To edit PsyNeuLink's files, use your own checkout: Settings ▸ Developer."
        )
    return (
        f"This file is part of PsyNeuLink from {source}, which PsyNeuView keeps identical to "
        "its source, so it can't be edited here. To edit PsyNeuLink's files, use your own "
        "checkout: Settings ▸ Developer."
    )


def _downloaded_copy(path: Path) -> Optional[tuple[Kind, Path]]:
    """(kind, root) of the copy PsyNeuView downloaded that resolved ``path`` is in."""
    sources = managed_root_of(path)
    if sources is not None:
        sources = sources.resolve()
        parts = path.relative_to(sources).parts
        # The folder's own files and PsyNeuView's state in it aren't a copy's.
        if len(parts) > 1 and parts[0] != _STATE_DIRNAME:
            return "github", sources / parts[0]
        return None
    releases = pnl_releases.releases_dir().resolve()
    return ("pypi", releases) if path.is_relative_to(releases) else None


def _known_checkout(path: Path) -> Optional[Path]:
    """The checkout the user made a choice about that ``path`` is in: the
    innermost, if one is inside another."""
    roots = [Path(root) for root in _roots(PROTECTED_KEY, ALLOWED_KEY)]
    return max((r for r in roots if path.is_relative_to(r)), key=lambda r: len(r.parts), default=None)


def ownership(path: str | Path) -> Optional[PnlOwnership]:
    """The PsyNeuLink that owns ``path``, in use or not, and whether it may be
    edited. None for an ordinary file."""
    try:
        resolved = Path(path).resolve()
    except OSError:
        return None
    found = _active_install()
    in_use = found is not None and resolved.is_relative_to(found[1])
    if not in_use:
        found = _downloaded_copy(resolved)
        if found is None:
            checkout = _known_checkout(resolved)
            if checkout is None:
                return None
            found = "local", checkout
    kind, root = found
    editable = kind == "local" and _local_checkout_editable(root)
    return {"kind": kind, "root": str(root), "editable": editable, "message": _message(kind, root, editable, in_use)}


def guard_write(path: str | Path) -> None:
    """Refuse a write to a protected file of a PsyNeuLink."""
    owned = ownership(path)
    if owned is not None and not owned["editable"]:
        raise PsyNeuLinkFileIsProtected(str(path), owned)


def set_checkout_protected(path: str | Path, protect: bool) -> PnlOwnership:
    """Protect from edits (or allow edits in) the local checkout that owns ``path``.

    Managed installs can't be changed either way: they are always protected.
    """
    owned = ownership(path)
    if owned is None or owned["kind"] != "local":
        raise ValueError(
            "Only your own PsyNeuLink checkout can be protected or allowed edits; "
            "a PsyNeuLink that PsyNeuView manages is always protected."
        )
    active = _active_install()
    in_use = active is not None and str(active[1]) == owned["root"]
    config_path = app_config_path()
    with app_settings._lock:
        config = app_settings._read_config(config_path)
        protected = set(config.get(PROTECTED_KEY, []) or [])
        (protected.add if protect else protected.discard)(owned["root"])
        config[PROTECTED_KEY] = sorted(protected)
        allowed = set(config.get(ALLOWED_KEY, []) or [])
        if protect:
            # The old opt-in wins over protection, so protecting means leaving it.
            allowed.discard(owned["root"])
        elif not in_use:
            allowed.add(owned["root"])
        if allowed or ALLOWED_KEY in config:
            config[ALLOWED_KEY] = sorted(allowed)
        app_settings._write_config_atomic(config_path, config)
    return ownership(path)  # type: ignore[return-value]
