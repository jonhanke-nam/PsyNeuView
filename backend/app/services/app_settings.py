"""Small app-wide user preferences persisted in ``~/.psyneuview.json`` — the
same config file that holds ``model_dirs`` / ``source_history`` (note the legacy
misspelling of the filename; it is *not* ``.psyneuview.json``).

Three settings live here. Two are in Settings ▸ General ▸ Model files:

* the **global sidecar-placement default** (#933): where new sidecars go for a
  model that has no explicit per-model override — ``lateral`` (next to the
  ``.py``), ``dotfolder`` (a hidden ``.psyneuview/``), or ``auto`` (the
  built-in rule);
* **autosave** (#1347): off (the default), or on with the number of seconds
  without an edit after which the page saves. The page does the saving, with
  the same request a manual Save sends; the backend only remembers the choice.

And in Settings ▸ General ▸ Model files ▸ Versions, **checkpoints** (#722):
whether PsyNeuView keeps automatic versions of each model, how often while
editing, and how many it keeps. Off until the user answers the one-time
question on their first edit (``asked``).

And one in Settings ▸ General ▸ Running models: the **run time limit**
(#681), how many seconds a run may take before it is stopped (120 by
default), so a run that never ends can't hold the model engine for ever.

Reads degrade to the defaults on a missing/malformed file; writes are atomic +
lock-serialized, the same pattern as :mod:`source_history`.
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Optional

from app.services.app_config import app_config_path

_PLACEMENT_KEY = "sidecar_placement_default"
_VALID = ("auto", "lateral", "dotfolder")

_AUTOSAVE_KEY = "autosave"
#: Autosave is off unless the user turns it on (#1347): with it off, a model's
#: ``.py`` changes only when Save is pressed, which is what an external editor
#: (PyCharm) open on the same file needs (#1029, #1027).
AUTOSAVE_DEFAULT_ENABLED = False
AUTOSAVE_DEFAULT_SECONDS = 10
AUTOSAVE_MIN_SECONDS = 2
AUTOSAVE_MAX_SECONDS = 600

_RUN_LIMIT_KEY = "run_time_limit"
#: A run is stopped after this many seconds (#681): Settings ▸ General ▸
#: Running models. Long enough for a slow model, finite for one that never ends.
RUN_LIMIT_DEFAULT_SECONDS = 120
RUN_LIMIT_MIN_SECONDS = 5
RUN_LIMIT_MAX_SECONDS = 3600
_LEARN_LIMIT_KEY = "learn_time_limit"
#: A training is stopped after this many seconds (#882): Settings ▸ General ▸
#: Running models, "Stop learning after", beside Run's. Training is longer
#: work than a run, so its own setting, ten minutes by default; up to a day.
LEARN_LIMIT_DEFAULT_SECONDS = 600
LEARN_LIMIT_MIN_SECONDS = 60
LEARN_LIMIT_MAX_SECONDS = 86400
# #799: the most passes in one trial of a run; 0 turns the limit off.
_PASS_LIMIT_KEY = "pass_limit"
PASS_LIMIT_DEFAULT = 1000
PASS_LIMIT_MIN = 10
PASS_LIMIT_MAX = 1_000_000

_lock = threading.Lock()


def get_default_placement(*, config_file: Optional[Path] = None) -> Optional[str]:
    """The global placement default, or ``None`` if unset/invalid (caller then
    falls back to ``auto``)."""
    path = config_file or app_config_path()
    with _lock:
        value = _read_config(path).get(_PLACEMENT_KEY)
    return value if value in _VALID else None


def set_default_placement(value: Optional[str], *, config_file: Optional[Path] = None) -> None:
    """Persist the global placement default. ``None`` (or an invalid value)
    clears it, so the built-in ``auto`` rule applies again.

    Raises ``ValueError`` for a non-null value outside the accepted set, so a
    route can surface a 400 rather than silently writing garbage."""
    if value is not None and value not in _VALID:
        raise ValueError(f"invalid placement: {value!r} (expected one of {_VALID} or null)")
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        if value is None:
            config.pop(_PLACEMENT_KEY, None)
        else:
            config[_PLACEMENT_KEY] = value
        _write_config_atomic(path, config)


def get_autosave(*, config_file: Optional[Path] = None) -> dict:
    """``{"enabled": bool, "seconds": int}``; the defaults for anything unset
    or invalid, so a hand-edited file can't switch autosave on by accident."""
    path = config_file or app_config_path()
    with _lock:
        stored = _read_config(path).get(_AUTOSAVE_KEY)
    stored = stored if isinstance(stored, dict) else {}
    enabled = stored.get("enabled")
    seconds = stored.get("seconds")
    return {
        "enabled": enabled if isinstance(enabled, bool) else AUTOSAVE_DEFAULT_ENABLED,
        "seconds": seconds if _valid_seconds(seconds) else AUTOSAVE_DEFAULT_SECONDS,
    }


def set_autosave(
    *,
    enabled: Optional[bool] = None,
    seconds: Optional[int] = None,
    config_file: Optional[Path] = None,
) -> dict:
    """Change either or both parts of the autosave setting; returns the result.

    Raises ``ValueError`` for seconds outside
    ``AUTOSAVE_MIN_SECONDS``–``AUTOSAVE_MAX_SECONDS``, so a route can answer 400
    rather than store a value the page would have to second-guess."""
    if seconds is not None and not _valid_seconds(seconds):
        raise ValueError(
            f"seconds must be a whole number from {AUTOSAVE_MIN_SECONDS} to {AUTOSAVE_MAX_SECONDS}"
        )
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        current = config.get(_AUTOSAVE_KEY)
        current = dict(current) if isinstance(current, dict) else {}
        if enabled is not None:
            current["enabled"] = bool(enabled)
        if seconds is not None:
            current["seconds"] = int(seconds)
        config[_AUTOSAVE_KEY] = current
        _write_config_atomic(path, config)
    return get_autosave(config_file=path)


_CHECKPOINTS_KEY = "checkpoints"

#: Checkpoints (#722): automatic versions of each model, kept by PsyNeuView
#: under ~/.psyneuview/checkpoints and never in the project folder. Off until
#: the user says yes to the one-time question on their first edit.
#: ``(default, min, max)`` for each number; the pruning rules follow Time
#: Machine: everything from the last ``keep_all_hours``, one per hour for
#: ``keep_hourly_days``, one per day for ``keep_daily_days``, and at most
#: ``max_mb`` per model.
CHECKPOINT_LIMITS: dict[str, tuple[int, int, int]] = {
    "minutes": (5, 1, 60),
    "keep_all_hours": (1, 1, 48),
    "keep_hourly_days": (1, 1, 30),
    "keep_daily_days": (30, 1, 365),
    "max_mb": (100, 10, 10_000),
}


def _valid_int(value: object, lo: int, hi: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and lo <= value <= hi


def get_checkpoints(*, config_file: Optional[Path] = None) -> dict:
    """``{"enabled", "asked", "minutes", "keep_all_hours", "keep_hourly_days",
    "keep_daily_days", "max_mb"}``; the defaults for anything unset or invalid,
    so a hand-edited file can't switch checkpoints on by accident."""
    path = config_file or app_config_path()
    with _lock:
        stored = _read_config(path).get(_CHECKPOINTS_KEY)
    stored = stored if isinstance(stored, dict) else {}
    out: dict = {
        "enabled": stored.get("enabled") if isinstance(stored.get("enabled"), bool) else False,
        "asked": stored.get("asked") if isinstance(stored.get("asked"), bool) else False,
    }
    for key, (default, lo, hi) in CHECKPOINT_LIMITS.items():
        value = stored.get(key)
        out[key] = value if _valid_int(value, lo, hi) else default
    return out


def set_checkpoints(patch: dict, *, config_file: Optional[Path] = None) -> dict:
    """Change any of the checkpoint settings; returns the result.

    Raises ``ValueError`` for an unknown key or a number outside its range,
    so a route can answer 400."""
    clean: dict = {}
    for key, value in patch.items():
        if value is None:
            continue
        if key in ("enabled", "asked"):
            if not isinstance(value, bool):
                raise ValueError(f"{key} must be true or false")
            clean[key] = value
        elif key in CHECKPOINT_LIMITS:
            _, lo, hi = CHECKPOINT_LIMITS[key]
            if not _valid_int(value, lo, hi):
                raise ValueError(f"{key} must be a whole number from {lo} to {hi}")
            clean[key] = int(value)
        else:
            raise ValueError(f"unknown checkpoint setting: {key}")
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        current = config.get(_CHECKPOINTS_KEY)
        current = dict(current) if isinstance(current, dict) else {}
        current.update(clean)
        config[_CHECKPOINTS_KEY] = current
        _write_config_atomic(path, config)
    return get_checkpoints(config_file=path)


def _valid_run_limit(value: object) -> bool:
    return (
        isinstance(value, int)
        and not isinstance(value, bool)
        and RUN_LIMIT_MIN_SECONDS <= value <= RUN_LIMIT_MAX_SECONDS
    )


def get_run_time_limit(*, config_file: Optional[Path] = None) -> int:
    """The run time limit in seconds (#681); the default for anything unset or invalid."""
    path = config_file or app_config_path()
    with _lock:
        value = _read_config(path).get(_RUN_LIMIT_KEY)
    return value if _valid_run_limit(value) else RUN_LIMIT_DEFAULT_SECONDS


def set_run_time_limit(seconds: int, *, config_file: Optional[Path] = None) -> int:
    """Store the run time limit. Raises ``ValueError`` outside
    ``RUN_LIMIT_MIN_SECONDS``–``RUN_LIMIT_MAX_SECONDS``."""
    if not _valid_run_limit(seconds):
        raise ValueError(
            f"seconds must be a whole number from {RUN_LIMIT_MIN_SECONDS} to {RUN_LIMIT_MAX_SECONDS}"
        )
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        config[_RUN_LIMIT_KEY] = int(seconds)
        _write_config_atomic(path, config)
    return get_run_time_limit(config_file=path)


def _valid_learn_limit(value: object) -> bool:
    return (
        isinstance(value, int)
        and not isinstance(value, bool)
        and LEARN_LIMIT_MIN_SECONDS <= value <= LEARN_LIMIT_MAX_SECONDS
    )


def get_learn_time_limit(*, config_file: Optional[Path] = None) -> int:
    """The training time limit in seconds (#882); the default for anything unset or invalid."""
    path = config_file or app_config_path()
    with _lock:
        value = _read_config(path).get(_LEARN_LIMIT_KEY)
    return value if _valid_learn_limit(value) else LEARN_LIMIT_DEFAULT_SECONDS


def set_learn_time_limit(seconds: int, *, config_file: Optional[Path] = None) -> int:
    """Store the training time limit. Raises ``ValueError`` outside
    ``LEARN_LIMIT_MIN_SECONDS``–``LEARN_LIMIT_MAX_SECONDS``."""
    if not _valid_learn_limit(seconds):
        raise ValueError(
            f"seconds must be a whole number from {LEARN_LIMIT_MIN_SECONDS} to {LEARN_LIMIT_MAX_SECONDS}"
        )
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        config[_LEARN_LIMIT_KEY] = int(seconds)
        _write_config_atomic(path, config)
    return get_learn_time_limit(config_file=path)


def valid_pass_limit(value: object) -> bool:
    return (
        isinstance(value, int)
        and not isinstance(value, bool)
        and (value == 0 or PASS_LIMIT_MIN <= value <= PASS_LIMIT_MAX)
    )


def get_pass_limit(*, config_file: Optional[Path] = None) -> int:
    """The most passes in one trial (#799), 0 for no limit; the default for anything unset or invalid."""
    path = config_file or app_config_path()
    with _lock:
        value = _read_config(path).get(_PASS_LIMIT_KEY)
    return value if valid_pass_limit(value) else PASS_LIMIT_DEFAULT


def set_pass_limit(passes: int, *, config_file: Optional[Path] = None) -> int:
    """Store it. Raises ``ValueError`` for anything but 0 or
    ``PASS_LIMIT_MIN``–``PASS_LIMIT_MAX``."""
    if not valid_pass_limit(passes):
        raise ValueError(f"passes must be 0, for no limit, or a whole number from {PASS_LIMIT_MIN} to {PASS_LIMIT_MAX}")
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        config[_PASS_LIMIT_KEY] = int(passes)
        _write_config_atomic(path, config)
    return get_pass_limit(config_file=path)


def _valid_seconds(value: object) -> bool:
    return (
        isinstance(value, int)
        and not isinstance(value, bool)
        and AUTOSAVE_MIN_SECONDS <= value <= AUTOSAVE_MAX_SECONDS
    )


def _read_config(path: Path) -> dict:
    """Best-effort read of the JSON config file. Returns ``{}`` on any failure."""
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}


def _write_config_atomic(path: Path, config: dict) -> None:
    """Write ``config`` to ``path`` atomically via tempfile + os.replace, so a
    crash mid-write never leaves half-written JSON (mirrors ``source_history``)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".psyneuview.", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(config, f, indent=2, sort_keys=True)
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise
