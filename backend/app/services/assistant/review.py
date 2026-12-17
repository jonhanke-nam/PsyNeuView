"""Review state for assistant-written model files (#179).

Writing a model and opening it amount to running code. So content the
assistant wrote never runs with the user's permissions until the user has
looked at it and approved it. This module keeps that state, by content hash,
on disk so it survives a restart.

Only files the assistant has written are ever tracked. A user's own file is
never in the state, so ``is_runnable`` answers True for it without reading
anything, and the app behaves exactly as it did before the assistant existed.

The state is one small JSON file::

    {"files": {"<real path>": {"approved": "<sha256>" | null, "written": "<sha256>", "written_norm": "<sha256>"}}}

A tracked path is runnable only while its content hashes to ``approved``.
Approving records the hash of what was approved; any later edit, by the
assistant or by hand, no longer matches and the file is unreviewed again.

``written_norm`` is the hash of a normalised form of what was written (line
endings, trailing whitespace, blank and comment-only lines dropped), so a
copy of unreviewed text that differs only in those is still recognised as
unreviewed wherever it turns up. That is a convenience against accidents
and the obvious trick, not a boundary: a copy the user edits by hand is the
user's, and it runs as the user's own file does.

A ``.bak`` of the state is kept beside it. If the state can't be parsed and
neither can the backup, the state is unknown: nothing tracked can be told
from untracked, so every route that executes a model refuses until the file
is repaired or removed. A user who never had a state file is unaffected.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import sys
import threading
from pathlib import Path

from app.services.assistant import import_guard

logger = logging.getLogger(__name__)

#: Redirects the review-state file (tests, or two app instances).
STATE_ENV = "PSYNEUVIEW_ASSISTANT_REVIEW_FILE"

#: The reason the page recognises in a 409 from any blocked route.
REASON = "assistant_code_unreviewed"
#: The reason when the review state itself can't be read (every guard fails closed).
REASON_UNREADABLE = "assistant_review_state_unreadable"

# Re-entrant: _load takes it too, and is called from inside it (#311).
_lock = threading.RLock()
_cache: dict | None = None
_cache_key: tuple | None = None
#: Set when the state file exists but can't be read, and nor can its backup.
_broken: bool = False

#: Characters that change how text reads without changing how it runs, or
#: the reverse: bidirectional overrides and isolates, zero-width characters,
#: the byte-order mark. Flagged in warnings and shown visibly by the page.
INVISIBLE_RE = re.compile("[\u200b\u200c\u200d\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\u00ad]")


class UnreviewedAssistantCode(Exception):
    """A route tried to execute assistant-written content the user hasn't
    approved. Answered as 409 with ``reason: "assistant_code_unreviewed"``.
    ``path`` is the file to review, which may be a sibling of the one asked
    for (see ``require_runnable``)."""

    reason = REASON

    def __init__(self, path: str, message: str | None = None, *, reason: str | None = None):
        self.path = path
        if reason:
            self.reason = reason
        super().__init__(
            message
            or f"{Path(path).name} was written by the AI assistant and hasn't been "
            f"reviewed yet. Review it and approve it before opening or running it."
        )


def state_path() -> Path:
    override = os.environ.get(STATE_ENV, "").strip()
    if override:
        return Path(override).expanduser()
    return Path.home() / ".psyneuview" / "assistant-review.json"


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def normalised(text: str) -> str:
    """``text`` with line endings, trailing whitespace, blank lines and
    comment-only lines taken out. Two texts with the same normalised form
    run the same Python, give or take a comment."""
    out = []
    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = line.rstrip()
        if not line or line.lstrip().startswith("#"):
            continue
        out.append(line)
    return "\n".join(out)


def normalised_hash(text: str) -> str:
    return content_hash(normalised(text))


def _key(path: str) -> str:
    # The real path, as the key a new entry is stored under. It is not the
    # identity a lookup uses: realpath keeps the spelling it was given, and a
    # macOS volume ignores case and may hand back decomposed accents, so
    # ``HX.py`` and ``hx.py`` are one file under two keys. Lookups go through
    # ``_find`` (#187).
    try:
        return os.path.realpath(str(path))
    except OSError:
        return str(path)


def _find(files: dict, path: str) -> str | None:
    """The key in ``files`` that ``path`` names, under any spelling: folded
    case, composed accents, or the same file on disk (a hard link included).
    The import guard matches files the same way."""
    if not files or not path:
        return None
    return import_guard.find_tracked(files, str(path))


def _entry_key(files: dict, path: str) -> str:
    """The key to update for ``path``: the one it already has, else a new one."""
    return _find(files, path) or _key(path)


def backup_path() -> Path:
    p = state_path()
    return p.with_name(p.name + ".bak")


def _parse(p: Path) -> dict | None:
    """The ``files`` mapping in ``p``, or None when it can't be read or parsed."""
    return import_guard._parse(str(p))


def _load() -> dict:
    """The state, read from disk only when the file changed (or the override
    moved). An absent file means nothing is tracked, which is the common
    case. A file that can't be parsed is read from its ``.bak``; if that
    fails too the state is unknown (``state_broken()``), which every
    execution guard treats as "refuse"."""
    global _cache, _cache_key, _broken
    with _lock:
        return _load_locked()


def _stat_key(path: str) -> tuple:
    try:
        st = os.stat(path)
    except OSError:
        return (None, None, None, None)
    # The inode too: every save replaces the file, so a rewrite of the same
    # size within a coarse timestamp still reads as changed (#311).
    return (st.st_mtime_ns, st.st_size, st.st_ino, st.st_ctime_ns)


def _state_key(p: Path) -> tuple:
    """What the state read from disk depends on: the record, and, when the
    record is missing, its backup and the marker the assistant leaves. All
    three, so a backup or marker that comes or goes while the record is
    missing is read again, not served from the cache (#311, U5)."""
    return (str(p), _stat_key(str(p)), _stat_key(str(p) + ".bak"), _stat_key(str(p) + ".written"))


def _load_locked() -> dict:
    global _cache, _cache_key, _broken
    p = state_path()
    key = _state_key(p)
    if _cache is not None and key == _cache_key:
        return _cache
    files: dict = {}
    broken = False
    record_missing = key[1][0] is None
    if record_missing:
        # No record. Its backup, or the marker the assistant leaves once it
        # has written files, say one existed: read the backup, or fail closed
        # (#311, T4, U5).
        files, broken = import_guard.read_state(str(p))
        if broken:
            logger.error("assistant review state missing (%s) though the assistant has written files; refusing to "
                         "run models until it is restored from its backup or reset", p)
    else:
        # The same reader the sandbox worker uses, so both see one state.
        files, broken = import_guard.read_state(str(p))
        if broken:
            logger.error("assistant review state unreadable and no usable backup (%s); refusing to run models until it is repaired or removed", p)
        elif _parse(p) is None:
            logger.warning("assistant review state unreadable; using its backup (%s)", backup_path())
    result = {"files": files}
    _broken = broken
    if _state_key(p) == key:
        _cache, _cache_key = result, key
    else:
        # The files changed while they were read (the record or its backup
        # deleted, say): what was read is answered now but not kept, so the
        # next look reads them again. Kept under the earlier key, it was
        # served after the record and its backup were both gone, as a state
        # that wasn't broken (#311, a CI run of PR #841).
        _cache, _cache_key = None, None
    return result


def _kept_versions_exist() -> bool:
    try:
        from app.services.assistant import files as assistant_files
        d = assistant_files.previous_versions_dir()
        return d.is_dir() and any(d.iterdir())
    except Exception:  # noqa: BLE001
        return False


def _files_and_broken() -> tuple[dict, bool]:
    """The tracked files and whether the state is broken, from one read:
    another thread's read can't change ``_broken`` in between."""
    with _lock:
        files = _load_locked()["files"]
        return files, _broken


def state_broken() -> bool:
    """True when a state file exists but neither it nor its backup can be read."""
    return _files_and_broken()[1]


def _save(state: dict) -> None:
    global _cache, _cache_key
    p = state_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(state, indent=2, sort_keys=True), encoding="utf-8")
    # The backup is the last good state: written before the replace, so a
    # crash mid-write leaves one of the two readable.
    if p.exists() and _parse(p) is not None:
        try:
            os.replace(p, backup_path())
            # The replace moved the live file; the new state lands below.
        except OSError:
            pass
    os.replace(tmp, p)
    if not backup_path().exists():
        try:
            backup_path().write_text(p.read_text(encoding="utf-8"), encoding="utf-8")
        except OSError:
            pass
    _cache, _cache_key = None, None


def written_marker_path() -> Path:
    """Left beside the record the first time the assistant writes a file
    (#311, U5): with it there, a record missing along with its backup
    reads as unknown (every guard refuses), not as nothing tracked."""
    p = state_path()
    return p.with_name(p.name + ".written")


def _note_written() -> None:
    m = written_marker_path()
    if not m.exists():
        m.parent.mkdir(parents=True, exist_ok=True)
        m.write_text("The AI assistant has written files; see assistant-review.json.\n", encoding="utf-8")


def mark_unreviewed(path: str, text: str) -> tuple[str, dict | None]:
    """Record that the assistant wrote ``text`` to ``path``. Nothing at that
    path runs until ``mark_reviewed`` is called with the content as it then is.
    Returns the key and the entry it replaced, for ``restore_entry`` when the
    write this was recorded for doesn't happen. Raises if the state can't be
    saved: the caller must not write then."""
    with _lock:
        state = _load()
        files = dict(state["files"])
        key = _entry_key(files, path)
        previous = files.get(key)
        files[key] = {"approved": None, "written": content_hash(text), "written_norm": normalised_hash(text)}
        # The marker first, and a failure to leave it raises like a failure
        # to save: without it, the record deleted with its backup would read
        # as nothing tracked rather than unknown (#311, U5). It used to be
        # left after the save, and a failure only logged.
        _note_written()
        _save({"files": files})
        return key, previous


def restore_entry(key: str, previous: dict | None) -> None:
    """Undo a ``mark_unreviewed`` whose write didn't happen."""
    with _lock:
        files = dict(_load()["files"])
        if previous is None:
            files.pop(key, None)
        else:
            files[key] = previous
        _save({"files": files})


def mark_reviewed(path: str, text: str) -> None:
    """The user looked at ``text`` (the content as it is now) and approved it.
    Only this exact content runs; a later change makes it unreviewed again."""
    with _lock:
        state = _load()
        files = dict(state["files"])
        key = _entry_key(files, path)
        entry = dict(files.get(key) or {})
        entry["approved"] = content_hash(text)
        files[key] = entry
        _save({"files": files})


def is_tracked(path: str) -> bool:
    """True only for a file the assistant has written (the state's keys)."""
    return _find(_load()["files"], path) is not None


def is_runnable(path: str, text: str) -> bool:
    """False only for unreviewed assistant-written content.

    A path the assistant never wrote is always runnable; this is what keeps the
    app unchanged for anyone not using the assistant.
    """
    files = _load()["files"]
    entry = files.get(_find(files, path)) if files else None
    if entry is None:
        return True
    approved = entry.get("approved")
    return approved is not None and approved == content_hash(text)


def is_unreviewed_content(text: str) -> bool:
    """True if ``text`` is something the assistant wrote that nobody has
    approved (under any path), exactly or in normalised form (see the
    module docstring for what that covers and what it doesn't). For routes
    that take text or an upload rather than a tracked path: a copy of
    unreviewed content doesn't become runnable by being saved, uploaded or
    bundled under another name."""
    files = _load()["files"]
    if not files:
        return False
    h = content_hash(text)
    if any(e.get("approved") == h for e in files.values()):
        return False
    if any(e.get("written") == h for e in files.values()):
        return True
    n = normalised_hash(text)
    unreviewed = [e for e in files.values() if e.get("approved") != e.get("written")]
    return any(e.get("written_norm") == n for e in unreviewed)


def refuse_unreviewed_text(path: str, text: str) -> None:
    """For a route that takes text from the page and would execute it (a
    save, a preview, a copy): refuse if ``text`` is unreviewed assistant
    content. The path is tracked under it, so a copy under a new name needs
    the same review as the original; the caller has usually written the
    file already, which is fine: written, not run."""
    if is_unreviewed_content(text):
        mark_unreviewed(path, text)
        raise UnreviewedAssistantCode(path)


def status(path: str) -> dict:
    """What the page needs to show: tracked, and runnable as the file is now."""
    files = _load()["files"]
    entry = files.get(_find(files, path)) if files else None
    if entry is None:
        return {"tracked": False, "runnable": True}
    try:
        text = Path(path).read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return {"tracked": True, "runnable": False}
    return {"tracked": True, "runnable": is_runnable(path, text)}


def require_runnable(path: str) -> None:
    """The execution guard: raise ``UnreviewedAssistantCode`` if the file at
    ``path`` is unreviewed assistant-written content.

    Called by every route that executes a model (``run_in_sandbox`` and the
    in-process importers), so the check costs one dict lookup when the
    assistant has never written anything, and never reads a user's own file.
    """
    if not path:
        return
    if state_broken():
        raise UnreviewedAssistantCode(
            str(path),
            f"The AI assistant's review state ({state_path()}) can't be read, so it isn't known whether "
            f"{Path(path).name} was written by the assistant. Repair or remove that file (and its .bak) to go on.",
            reason="assistant_review_state_unreadable",
        )
    if is_tracked(path):
        try:
            text = Path(path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            # Unreadable content can't have been reviewed.
            raise UnreviewedAssistantCode(str(path))
        if not is_runnable(path, text):
            raise UnreviewedAssistantCode(str(path))


def guard_imports():
    """A context for an in-process model load: the import guard sees the
    state as it is now, and a tracked, unapproved import becomes the 409
    naming that file. The sandbox worker does the same at its task boundary."""
    return _GuardImports()


class _GuardImports:
    def __enter__(self):
        import_guard.refresh(exempt_roots=exempt_roots())
        # The audit hook on this thread too: a tracked, unapproved file
        # opened, compiled, run or handed to a process by the model (#187).
        self._active = import_guard.active()
        self._active.__enter__()
        return self

    def __exit__(self, exc_type, exc, tb):
        self._active.__exit__(exc_type, exc, tb)
        if isinstance(exc, import_guard.UnreviewedImport):
            raise UnreviewedAssistantCode(
                exc.path, str(exc),
                reason="assistant_review_state_unreadable" if exc.state_unreadable else None,
            ) from None
        return False


_exempt_cache: tuple[float, list[str]] = (0.0, [])


def exempt_roots() -> list[str]:
    """Roots the guard never vets or purges besides the libraries it knows:
    the active PsyNeuLink checkout, which the app can point at any folder
    (``~/.psyneuview/sources/...`` or a user's own). Looked up at most every
    few seconds."""
    global _exempt_cache
    import time as _time

    now = _time.monotonic()
    if now - _exempt_cache[0] < 5.0:
        return _exempt_cache[1]
    roots: list[str] = []
    try:
        from app.services import locations

        active = locations._active_pnl_path()
        if active:
            roots.append(str(active))
    except Exception:
        pass
    _exempt_cache = (now, roots)
    return roots


def unreviewed_paths() -> list[str]:
    """The files the assistant wrote whose content now isn't the content the
    user approved: on the safe path from the moment the assistant writes
    them until they are reviewed (#200). Tracked files are few and small,
    and each is hashed as it is now, never from a cache."""
    files = _load()["files"]
    out = []
    for key, entry in (files or {}).items():
        approved = entry.get("approved")
        if approved is None:
            out.append(key)
            continue
        try:
            text = Path(key).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            out.append(key)
            continue
        if content_hash(text) != approved:
            out.append(key)
    return out


def worker_must_be_fresh(model_path: str | None = None) -> bool:
    """Whether a task must run on the safe path: a process no earlier model
    touched (#187), under the OS sandbox when it can be applied (#311).

    Only while the experimental assistant is on (#200), and since #518 only
    for a run that may reach a file the assistant wrote that nobody has
    reviewed (``reach.py``), or when the review record can't be read. Every
    other run stays in the warm worker with its built-model cache; a file
    once reviewed is the user's own. Decided here, from the state the server
    reads itself, never from anything in a worker."""
    from app.services import experimental
    if not experimental.live():
        return False
    if state_broken():
        return True
    if not model_path:
        return False
    unreviewed = unreviewed_paths()
    if not unreviewed:
        return False
    from app.services.assistant import reach
    return reach.reaches(str(model_path), unreviewed)


def worker_payload_extras() -> dict:
    """What every task sent to a sandbox worker carries for the import
    guard: the state file's path and the roots never vetted."""
    return {"review_state": str(state_path()), "exempt_roots": exempt_roots(), "settings_files": settings_files()}


def settings_files() -> list[str]:
    """The app's settings file and its first name, which a model in the
    worker may not change while something is tracked (#187)."""
    try:
        from app.services import app_config
        return [str(app_config.app_config_path()), str(app_config.LEGACY_CONFIG_FILE)]
    except Exception:
        return []


# The server's own importers go through the same finder as the worker's,
# fed from this module's view of the state. Not inside the sandbox worker:
# it has its own guard (loaded by path) and imports this module only through
# a helper (executor's, for a run). A second guard installed there replaced
# the worker's loader wrapper, the worker took that for a model tampering
# with it and restarted after every run, and the built-model cache (#468)
# was never reused.
def _in_sandbox_worker() -> bool:
    main_file = getattr(sys.modules.get("__main__"), "__file__", None) or ""
    return os.path.basename(main_file) == "sandbox_worker.py"


if not _in_sandbox_worker():
    import_guard.install(provider=_files_and_broken)
    import_guard.install_audit_hook()
