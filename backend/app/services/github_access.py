"""Settings ▸ General ▸ GitHub ▸ Connect to GitHub (#639).

One switch for everything PsyNeuView sends to GitHub. Off, no request from
this backend reaches github.com or api.github.com, and each feature that
needs GitHub says so in the same words, with how to turn it back on.

What it covers (the full list is in docs/github-connection.md):

* PsyNeuLink copies from GitHub: the first download and every refresh
  (:mod:`clone_manager`), so installing or switching to a GitHub source,
  and the automatic "Latest development" install at start;
* how current a GitHub install is (:mod:`pnl_freshness`, GitHub's compare API);
* the branch list for a repo (:mod:`branch_lookup`);
* Open ▸ From GitHub repo… (:mod:`github_files`);
* checking whether a GitHub token works (:mod:`github_auth`, ``GET /user``);
* fetching checkouts whose remote is on GitHub (:mod:`checkout_updates`,
  :mod:`running_from`).

On by default. It is a connection, not an automatic behaviour: every
automatic thing that uses it has its own switch with its own consent
(automatic PsyNeuLink updates, checking checkouts for upstream changes, the
Mac app's update checks), and the default PsyNeuLink is installed from
GitHub, so off by default would break a new install. Turning it off is for
people who don't want PsyNeuView talking to GitHub at all.

Stored in ``~/.psyneuview.json`` under ``"github"``: ``{"enabled": bool}``.
A missing or malformed value reads as on, the default.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Optional

from app.services import app_settings
from app.services.app_config import app_config_path

_KEY = "github"
DEFAULT_ENABLED = True

#: Where the switch is, in the words Settings uses.
SETTING_PATH = "Settings ▸ General ▸ GitHub ▸ Connect to GitHub"

#: The one sentence every feature uses when GitHub is off.
OFF_MESSAGE = f"GitHub is turned off. To use it, turn on {SETTING_PATH}."

#: The ``reason`` an API error carries when GitHub is off, so the page can
#: show its notice rather than a network error.
OFF_REASON = "github_off"

_lock = threading.Lock()


class GitHubOff(Exception):
    """Raised instead of contacting GitHub while it is turned off."""

    reason = OFF_REASON

    def __init__(self, what: Optional[str] = None):
        message = f"{what}: {OFF_MESSAGE}" if what else OFF_MESSAGE
        super().__init__(message)


def enabled(*, config_file: Optional[Path] = None) -> bool:
    """Whether PsyNeuView may contact GitHub. Read from the file each call,
    so a change takes effect at once in every module."""
    path = config_file or app_config_path()
    with _lock:
        stored = app_settings._read_config(path).get(_KEY)
    value = stored.get("enabled") if isinstance(stored, dict) else None
    return value if isinstance(value, bool) else DEFAULT_ENABLED


def set_enabled(on: bool, *, config_file: Optional[Path] = None) -> dict:
    """Turn the connection on or off; returns :func:`get`'s answer.

    The cached GitHub sign-in is dropped either way: off, nothing may use
    it; on again, it is looked up afresh the next time it is needed."""
    path = config_file or app_config_path()
    with _lock:
        config = app_settings._read_config(path)
        config[_KEY] = {"enabled": bool(on)}
        app_settings._write_config_atomic(path, config)
    from app.services import branch_lookup, github_auth, github_files

    github_auth.clear()
    branch_lookup.clear_cache()
    github_files.clear_cache()
    return get(config_file=path)


def get(*, config_file: Optional[Path] = None) -> dict:
    """``{"enabled", "message", "setting"}`` for the API and the page."""
    return {"enabled": enabled(config_file=config_file), "message": OFF_MESSAGE, "setting": SETTING_PATH}


def require(what: Optional[str] = None) -> None:
    """Raise :class:`GitHubOff` when GitHub is off. Call it before any
    request to GitHub; ``what`` names the feature, for the message."""
    if not enabled():
        raise GitHubOff(what)


def is_github_url(url: Optional[str]) -> bool:
    """Whether a git remote or web address is on GitHub (https, ssh or
    ``git@github.com:`` form)."""
    text = (url or "").strip().lower()
    return "github.com" in text or "githubusercontent.com" in text
