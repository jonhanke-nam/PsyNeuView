"""The AI assistant as an experimental developer feature (#179, #200).

The assistant ships before its outside security review, so it is off unless a
developer turns it on in Settings ▸ Developer. Off means absent: the backend
registers none of the assistant's or the MCP bridge's routes, writes no MCP
link file, and makes no assistant network calls; model runs behave as they
did before the assistant existed (no run limits, no allow-listed environment).

The choice is kept in ``~/.psyneuview.json`` under ``experimental.assistant``,
like the other app settings. ``PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=1|0``
overrides it (CI runs the suites both ways).

The routes are registered when the server starts, so **turning it on takes
effect at the next start**. **Turning it off takes effect at once**: every
assistant route answers 404 from then on (``live()`` is checked on each
request), the assistant's own "on" is cleared, so turning the feature back on
never resumes sending anything without a fresh consent, and the MCP link file
is withdrawn. At the next start nothing is registered at all.

A container or hosted deployment never offers the assistant, whatever this
says (``deployment_mode.Capabilities.assistant``).
"""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

from app.services.app_config import app_config_path
from app.services.app_settings import _read_config, _write_config_atomic

logger = logging.getLogger(__name__)

ENV = "PSYNEUVIEW_ASSISTANT_EXPERIMENTAL"
_KEY = "experimental"
_ASSISTANT = "assistant"

_lock = threading.Lock()
#: Whether the assistant's routes were registered when this server started.
_at_start: bool | None = None
#: The choice now; starts as the stored one, changed by ``set_assistant``.
_wanted_now: bool | None = None


class ForcedByEnvironment(RuntimeError):
    """The environment fixes the choice; Settings can't change it."""


def _forced() -> bool | None:
    raw = os.environ.get(ENV, "").strip().lower()
    if raw in ("1", "on", "true", "yes"):
        return True
    if raw in ("0", "off", "false", "no"):
        return False
    return None


def _capable() -> bool:
    from app.services import deployment_mode
    return bool(deployment_mode.capabilities().assistant)


def stored(*, config_file: Path | None = None) -> bool:
    """The saved choice: on only if the file says exactly ``true``."""
    path = config_file or app_config_path()
    with _lock:
        section = _read_config(path).get(_KEY)
    return isinstance(section, dict) and section.get(_ASSISTANT) is True


def wanted() -> bool:
    """The choice now: the environment's, else the one last saved."""
    forced = _forced()
    if forced is not None:
        return forced
    global _wanted_now
    if _wanted_now is None:
        _wanted_now = stored()
    return _wanted_now


def started_on() -> bool:
    """Whether the assistant's routes were registered at this start."""
    global _at_start
    if _at_start is None:
        _at_start = wanted() and _capable()
    return _at_start


def live() -> bool:
    """Whether the assistant may act now: registered at start, still wanted,
    and the deployment allows it. Every assistant route and the run-time
    hardening (run limits, the allow-listed environment) ask this."""
    return started_on() and wanted() and _capable()


def set_assistant(on: bool, *, config_file: Path | None = None) -> dict:
    """Save the choice. Turning it off also turns the assistant itself off
    and withdraws the MCP link at once. Returns ``status()``."""
    if _forced() is not None:
        raise ForcedByEnvironment(f"{ENV} is set when PsyNeuView starts, so this can't be changed here.")
    global _wanted_now
    path = config_file or app_config_path()
    with _lock:
        config = _read_config(path)
        section = config.get(_KEY) if isinstance(config.get(_KEY), dict) else {}
        section[_ASSISTANT] = bool(on)
        config[_KEY] = section
        if not on:
            # The assistant's own "on" goes too (consent before change): the
            # next time the feature is turned on, nothing is sent until the
            # user turns the assistant on again, with its own confirmation.
            assistant = config.get("assistant")
            if isinstance(assistant, dict) and assistant.get("enabled"):
                assistant["enabled"] = False
        _write_config_atomic(path, config)
        _wanted_now = bool(on)
    if not on:
        _withdraw()
    return status()


def _withdraw() -> None:
    """What the assistant left running, ended now (never raises)."""
    try:
        from app.services.assistant import mcp_link
        mcp_link.release()
    except Exception:  # noqa: BLE001
        logger.exception("Couldn't withdraw the MCP link")
    try:
        # The warm worker was started with the assistant's run limits and
        # environment; a new one has neither. Waits for a run in progress.
        from app.services.sandbox import restart_warm_worker
        restart_warm_worker()
    except Exception:  # noqa: BLE001
        logger.exception("Couldn't restart the model runner")


def status() -> dict:
    """For Settings ▸ Developer."""
    return {
        "enabled": wanted(),
        "active": live(),
        "started_on": started_on(),
        "restart_needed": wanted() and _capable() and not started_on(),
        "available": _capable(),
        "forced": _forced() is not None,
    }


def _reset_for_tests(at_start: bool | None = None, wanted_now: bool | None = None) -> None:
    global _at_start, _wanted_now
    _at_start, _wanted_now = at_start, wanted_now
