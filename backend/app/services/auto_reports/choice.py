"""The person's answer about automatic reports, and the random ID (#796).

Kept in ``~/.psyneuview.json`` under ``automatic_reports``. Off unless the file
says exactly ``true``.

**On doesn't mean "you may send".** Sending doesn't exist, so nobody has been
asked about it. ``agreed_to_send`` is written as ``false`` with every answer
given now, so whatever sends reports one day has to ask again.
"""

from __future__ import annotations

import re
import uuid

from app.services import deployment_mode
from app.services.app_config import app_config_path
from app.services.app_settings import _lock, _read_config, _write_config_atomic

KEY = "automatic_reports"


def available() -> bool:
    """Only where PsyNeuView is one person's own: not in a container or on a
    hosted server, which several people share."""
    return deployment_mode.current_mode() in (deployment_mode.LOCAL, deployment_mode.MAC_APP)


def _clean(stored: object) -> dict:
    stored = stored if isinstance(stored, dict) else {}
    on = stored.get("on") is True and available()
    ident = stored.get("id")
    valid = isinstance(ident, str) and re.fullmatch(r"[0-9a-f]{32}", ident)
    return {"on": on, "asked": stored.get("asked") is True, "id": ident if on and valid else None}


def get() -> dict:
    """``{"on", "asked", "id"}``; the ID only while it is on."""
    with _lock:
        return _clean(_read_config(app_config_path()).get(KEY))


def change(*, on: bool | None = None, asked: bool | None = None, new_id: bool = False) -> dict:
    """Save an answer. Turning it on makes an ID; turning it off forgets it."""
    path = app_config_path()
    with _lock:
        config = _read_config(path)
        now = _clean(config.get(KEY))
        if asked is not None:
            now["asked"] = asked
        if on is not None:
            # Either way the question has been answered.
            now.update(on=on and available(), asked=True)
        if not now["on"]:
            now["id"] = None
        elif new_id or now["id"] is None:
            now["id"] = uuid.uuid4().hex
        config[KEY] = {**now, "agreed_to_send": False}
        _write_config_atomic(path, config)
    return now
