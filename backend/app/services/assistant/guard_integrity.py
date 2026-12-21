"""Integrity of the assistant's guard modules (#560, gap B11).

A model that runs on the fast path (the warm worker, no OS sandbox) runs as
the user, so it can write into PsyNeuView's own files. The guard modules
are the ones that matter most: later workers load them from disk, so a
changed ``import_guard.py`` or ``os_sandbox_apply.py`` would weaken every
later "sandboxed" run of assistant-written code, and the worker's own
tamper fingerprint can't tell, because it is taken from whatever was
loaded.

This module checks them, and **fails closed**:

- **At start** (the experimental assistant on), each guard module is hashed
  and compared with ``guard_hashes.json``, the hashes committed with the
  code. The hashes taken then are kept in the server's memory, where no
  model can reach.
- **Before each decision that relies on them**: every model run, Learn job
  and conversion while the assistant is on (``os_sandbox.refusal``), and
  turning the assistant on. Each file is hashed again (only when its
  status changed since the last check: inode, size, modification and
  status-change times, the last of which a process can't set back) and
  compared with the start's.

Any difference, a missing file or one that can't be read is a refusal that
names the files and says how to recover. It sticks until PsyNeuView is
restarted with the files restored: a file changed back is still a sign that
something wrote into the install.

What it can't do: a process running as the user could rewrite a guard
module *and* ``guard_hashes.json`` before PsyNeuView next starts, and the
start would then accept them. The install being read-only to model
processes (macOS: the fast-path worker's write protection, and the safe
path's sandbox) is what stops a model doing that; see
``docs/ai-assistant/os-sandbox.md``.

Developers who change a guard module regenerate the list::

    cd backend && python -m app.services.assistant.guard_integrity --write

``test_guard_integrity.py`` fails while it is out of date.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import sys
import threading
from pathlib import Path

logger = logging.getLogger(__name__)

APP_DIR = Path(__file__).resolve().parents[2]
MANIFEST = Path(__file__).resolve().with_name("guard_hashes.json")

#: The guard modules, relative to ``backend/app``: what a worker loads to
#: guard itself (the import guard, the OS sandbox, show_graph's guard, the
#: worker script and the modules it loads at start), and what the server
#: decides the safe path and the review with.
GUARD_FILES = (
    "services/assistant/import_guard.py",
    "services/assistant/guard_integrity.py",
    "services/assistant/reach.py",
    "services/assistant/review.py",
    "services/os_sandbox_apply.py",
    "services/os_sandbox.py",
    "services/show_graph_guard.py",
    "services/sandbox_worker.py",
    "services/sandbox.py",
    "services/fresh_source.py",
    "services/model_folder.py",
    "services/pnl_registry.py",
    "services/mdf_script.py",
    "services/error_details.py",
    "services/model_figures.py",
    "services/model_env.py",
    "services/run_limits.py",
)

_lock = threading.Lock()
_baseline: dict[str, str] | None = None
_stat_seen: dict[str, tuple] = {}
_problem: str | None = None


def _hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def current_hashes() -> dict[str, str]:
    """Every guard module's sha256 now; ``""`` for one that can't be read."""
    out = {}
    for rel in GUARD_FILES:
        try:
            out[rel] = _hash(APP_DIR / rel)
        except OSError:
            out[rel] = ""
    return out


def _signature(path: Path) -> tuple | None:
    try:
        st = os.stat(path)
    except OSError:
        return None
    return (st.st_ino, st.st_dev, st.st_size, st.st_mtime_ns, st.st_ctime_ns)


def _message(changed: list[str], when: str) -> str:
    names = ", ".join(f"app/{rel}" for rel in changed)
    return (
        f"PsyNeuView's own safety code has changed on disk {when} ({names}). While the AI assistant is on, "
        "model runs and turning the assistant on are refused, so a changed guard can't weaken them. "
        "Reinstall PsyNeuView, or restore the files (in a checkout: git checkout -- backend/app), then "
        "restart it. To run models meanwhile, turn the assistant off in Settings ▸ Developer. If you changed "
        "these files yourself, run `python -m app.services.assistant.guard_integrity --write` in backend/."
    )


def manifest() -> dict[str, str]:
    """The hashes committed with the code; empty when it can't be read."""
    try:
        data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    files = data.get("files") if isinstance(data, dict) else None
    return files if isinstance(files, dict) else {}


def at_start() -> str | None:
    """Hash the guard modules, compare them with ``guard_hashes.json`` and
    keep the hashes as the baseline for this server's life. Returns the
    problem, or None. Called when the server starts with the assistant on;
    the first ``check()`` calls it if the start didn't."""
    global _baseline, _problem
    with _lock:
        hashes = current_hashes()
        expected = manifest()
        changed = [rel for rel in GUARD_FILES if not hashes[rel] or hashes[rel] != expected.get(rel)]
        _baseline = hashes
        _stat_seen.clear()
        for rel in GUARD_FILES:
            _stat_seen[rel] = _signature(APP_DIR / rel)
        if changed and _problem is None:
            _problem = _message(changed, "since this version was installed")
            logger.error("Guard integrity: %s", _problem)
        return _problem


def check() -> str | None:
    """Why the guard modules can't be trusted now, or None (#560). Cheap
    when nothing changed: a file is hashed again only when its status did."""
    global _problem
    if _baseline is None:
        at_start()
    with _lock:
        if _problem is not None:
            return _problem
        changed = []
        for rel in GUARD_FILES:
            path = APP_DIR / rel
            sig = _signature(path)
            if sig is not None and sig == _stat_seen.get(rel):
                continue
            try:
                now = _hash(path)
            except OSError:
                now = ""
            if not now or now != _baseline.get(rel):
                changed.append(rel)
            else:
                _stat_seen[rel] = sig
        if changed:
            _problem = _message(changed, "since PsyNeuView started")
            logger.error("Guard integrity: %s", _problem)
        return _problem


def write_manifest() -> Path:
    """Regenerate ``guard_hashes.json`` from the files now (developers)."""
    body = {
        "about": "sha256 of each guard module, checked when PsyNeuView starts with the assistant on (#560). "
                 "Regenerate with: python -m app.services.assistant.guard_integrity --write",
        "files": current_hashes(),
    }
    MANIFEST.write_text(json.dumps(body, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    return MANIFEST


def _reset_for_tests() -> None:
    global _baseline, _problem
    with _lock:
        _baseline = None
        _problem = None
        _stat_seen.clear()


if __name__ == "__main__":
    if "--write" in sys.argv:
        print(f"wrote {write_manifest()}")
    else:
        stale = [rel for rel, h in current_hashes().items() if manifest().get(rel) != h]
        print("guard_hashes.json is current" if not stale else f"out of date: {', '.join(stale)}")
        sys.exit(1 if stale else 0)
