"""What a model's graph description depends on, as one string (#467).

The page keeps the description a load sent, for each view, so folding or
unfolding a composition can redraw the graph without loading the model again.
Before it reuses one, it asks whether the description would still come out
the same, by comparing this fingerprint with the one the load carried:

- the model file's contents;
- the other ``.py`` files in its folder (name, size, modified time), since a
  model may import a helper that sits next to it;
- which run of the model runner built it. A runner restart is how a different
  PsyNeuLink takes effect (an install, a checkout update, an edit to a local
  checkout), and the same file may then be described differently.

These are what the show_graph cache keys on, for the same reasons.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

from app.services.show_graph_cache import _folder_fingerprint

_generation = 0


def bump_generation() -> None:
    """The model runner restarted: descriptions from before may differ now."""
    global _generation
    _generation += 1


def fingerprint(file_path: str) -> str | None:
    """The fingerprint of ``file_path`` now, or None when it can't be read."""
    path = Path(file_path)
    try:
        content = path.read_bytes()
    except OSError:
        return None
    h = hashlib.sha256(content)
    h.update(json.dumps(
        {"folder": _folder_fingerprint(path.parent), "generation": _generation},
        sort_keys=True,
        default=str,
    ).encode())
    return h.hexdigest()
