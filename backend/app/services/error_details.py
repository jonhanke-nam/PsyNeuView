"""The full traceback of a model error, with each frame marked by whose code it is (#633).

The app showed only an error's last line ("RegistryError: Must specify a name
or component…"), so a reader could not tell whether PsyNeuView or PsyNeuLink
had failed. ``describe`` keeps the whole traceback, and marks every frame:

- ``psyneuview``: PsyNeuView's own code (``backend/app``);
- ``psyneulink``: the PsyNeuLink library;
- ``model``: the model file, or a helper file in its folder;
- ``python``: Python's standard library;
- ``library``: any other installed package (numpy, torch, graph-scheduler…);
- ``other``: anything else.

Privacy (the diagnostics policy): paths are cut to what identifies the code
(``psyneulink/core/…``, ``app/services/…``, the model file's name), the home
folder becomes ``~``, and of the model's own code only the line where the
error happened is kept. Library and PsyNeuView lines are kept, since they are
not the user's.

Standard library only: the model worker imports this as a sibling script.
"""

from __future__ import annotations

import os
import sys
import sysconfig
import traceback
from pathlib import Path

APP_DIR = str(Path(__file__).resolve().parents[1])  # backend/app
_HOME = os.path.expanduser("~")
_STDLIB = {
    os.path.realpath(p)
    for p in (sysconfig.get_paths().get("stdlib"), sysconfig.get_paths().get("platstdlib"))
    if p
}

OWNERS = ("psyneuview", "psyneulink", "model", "python", "library", "other")
LABELS = {
    "psyneuview": "PsyNeuView",
    "psyneulink": "PsyNeuLink",
    "model": "Your model",
    "python": "Python",
    "library": "Library",
    "other": "Other",
}
MAX_FRAMES = 60  # a deep recursion is cut in the middle, keeping both ends
MAX_CHAIN = 3


def scrub(text: str) -> str:
    """The home folder as ``~``."""
    return text.replace(_HOME, "~") if _HOME and _HOME != "/" else text


def owner_and_path(filename: str, model_path: str | None) -> tuple[str, str]:
    """Whose code a frame's file is, and the part of its path that says so."""
    if filename.startswith("<frozen "):
        return "python", filename
    if not filename or filename.startswith("<"):
        if model_path and filename in ("<user_model>", "user_model"):
            return "model", Path(model_path).name
        return "other", filename or "<unknown>"
    real = os.path.realpath(filename)
    if model_path:
        model = os.path.realpath(model_path)
        if real == model:
            return "model", Path(model_path).name
        folder = os.path.dirname(model)
        if real.startswith(folder + os.sep) and "site-packages" not in real:
            return "model", os.path.relpath(real, folder)
    parts = Path(real).parts
    if "psyneulink" in parts:
        i = len(parts) - 1 - parts[::-1].index("psyneulink")
        # The package folder, not the checkout of the same name above it.
        return "psyneulink", "/".join(parts[i:])
    if real.startswith(os.path.realpath(APP_DIR) + os.sep):
        return "psyneuview", "app/" + os.path.relpath(real, os.path.realpath(APP_DIR))
    if "site-packages" in parts or "dist-packages" in parts:
        key = "site-packages" if "site-packages" in parts else "dist-packages"
        return "library", "/".join(parts[parts.index(key) + 1:])
    for root in _STDLIB:
        if real.startswith(root + os.sep):
            return "python", os.path.relpath(real, root)
    return "other", Path(real).name


def _frames(tb, model_path: str | None) -> list[dict]:
    summary = traceback.extract_tb(tb)
    frames = []
    for f in summary:
        owner, path = owner_and_path(f.filename, model_path)
        frames.append({
            "owner": owner,
            "file": path,
            "line": f.lineno,
            "function": f.name,
            "code": (f.line or "").strip(),
        })
    # Of the model's own code, keep only the line the error happened at.
    deepest_model = max((i for i, fr in enumerate(frames) if fr["owner"] in ("model", "other")), default=None)
    for i, fr in enumerate(frames):
        if fr["owner"] in ("model", "other") and i != deepest_model:
            fr["code"] = ""
    if len(frames) > MAX_FRAMES:
        half = MAX_FRAMES // 2
        cut = len(frames) - MAX_FRAMES
        frames = frames[:half] + [{"owner": "other", "file": f"… {cut} frames left out …", "line": None,
                                   "function": "", "code": ""}] + frames[-half:]
    return frames


def _one(exc: BaseException, model_path: str | None) -> dict:
    return {
        "type": type(exc).__name__,
        "module": type(exc).__module__,
        "message": scrub(str(exc)),
        "frames": _frames(exc.__traceback__, model_path),
    }


def describe(exc: BaseException, model_path: str | None = None, task: str | None = None) -> dict:
    """The error, its traceback with each frame marked, and where it happened.

    ``chain`` holds the exceptions that led to it (``raise … from``, or one
    raised while handling another), outermost last, as Python prints them.
    """
    main = _one(exc, model_path)
    chain, seen, cur = [], {id(exc)}, exc
    while len(chain) < MAX_CHAIN:
        nxt = cur.__cause__ or (None if cur.__suppress_context__ else cur.__context__)
        if nxt is None or id(nxt) in seen:
            break
        seen.add(id(nxt))
        chain.insert(0, {**_one(nxt, model_path), "link": "cause" if cur.__cause__ is nxt else "context"})
        cur = nxt
    frames = main["frames"]
    deepest = frames[-1] if frames else None
    model_frames = [f for f in frames if f["owner"] == "model"]
    where = model_frames[-1] if model_frames else None
    out = {
        **main,
        "chain": chain,
        # Whose code raised it: the innermost frame's owner.
        "raisedIn": deepest["owner"] if deepest else None,
        "where": {"file": where["file"], "line": where["line"]} if where else None,
        "task": task,
    }
    out["text"] = as_text(out)
    return out


def _frame_lines(frames: list[dict]) -> list[str]:
    lines = []
    for f in frames:
        tag = f"[{LABELS.get(f['owner'], f['owner'])}]"
        if f["line"] is None:
            lines.append(f"  {f['file']}")
            continue
        lines.append(f'  {tag} File "{f["file"]}", line {f["line"]}, in {f["function"]}')
        if f["code"]:
            lines.append(f"      {f['code']}")
    return lines


def as_text(details: dict) -> str:
    """Like Python's own traceback, with each frame tagged by whose code it is."""
    out: list[str] = []
    links = {
        "cause": "The above exception was the direct cause of the following exception:",
        "context": "During handling of the above exception, another exception occurred:",
    }
    for i, part in enumerate(details.get("chain") or []):
        out += ["Traceback (most recent call last):", *_frame_lines(part["frames"]),
                f"{part['type']}: {part['message']}" if part["message"] else part["type"], "",
                links.get(part.get("link"), links["context"]), ""]
    out += ["Traceback (most recent call last):", *_frame_lines(details["frames"]),
            f"{details['type']}: {details['message']}" if details["message"] else details["type"]]
    return "\n".join(out)


def describe_current(model_path: str | None = None, task: str | None = None) -> dict | None:
    """``describe`` for the exception being handled, if any."""
    exc = sys.exc_info()[1]
    return describe(exc, model_path, task) if exc is not None else None
