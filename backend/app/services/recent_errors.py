"""The last few model errors with their full tracebacks, for the page and the diagnostics report (#633).

Every task the model worker runs (open, edit, preview, run, learn…) that ends
in an error carries ``errorDetails`` (see :mod:`error_details`). The sandbox
records each one here, under an id: the page asks for one by id to show it
under "Show details", and the diagnostics report includes them all.

Kept in memory only, and only the last ``KEEP``: a restart starts afresh.
Nothing here is the user's beyond the model file's name and the line the
error happened at (``error_details`` keeps no more).
"""

from __future__ import annotations

import itertools
import threading
import time
from collections import OrderedDict
from pathlib import Path

KEEP = 20

_lock = threading.Lock()
_errors: "OrderedDict[str, dict]" = OrderedDict()
_ids = itertools.count(1)


def record(details: dict, task: str | None = None, model_path: str | None = None) -> str:
    """Keep ``details`` and return its id."""
    with _lock:
        error_id = f"e{next(_ids)}-{int(time.time())}"
        _errors[error_id] = {
            "id": error_id,
            "time": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "task": task or details.get("task"),
            "model": Path(model_path).name if model_path else None,
            **{k: v for k, v in details.items() if k != "task"},
        }
        while len(_errors) > KEEP:
            _errors.popitem(last=False)
        return error_id


def get(error_id: str) -> dict | None:
    with _lock:
        return _errors.get(error_id)


def recent() -> list[dict]:
    """Newest first."""
    with _lock:
        return list(reversed(_errors.values()))


def clear() -> None:
    with _lock:
        _errors.clear()


def note_result(result, task: str | None, params: dict | None) -> None:
    """Record a worker result's ``errorDetails``, and put its id on the result."""
    if not isinstance(result, dict):
        return
    details = result.get("errorDetails")
    if not isinstance(details, dict) or result.get("errorId"):
        return
    result["errorId"] = record(details, task, (params or {}).get("file_path"))
