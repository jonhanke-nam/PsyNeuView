"""Checkpoints (#722): the routes behind File ▸ Versions…, File ▸ Save a
version…, the recovery offer when a model opens, and Settings ▸ General ▸
Model files ▸ Versions.

The store is ``app.services.checkpoints``. Checkpoints taken before a file is
replaced are taken by the writer itself (``file_writer.write_model_source``),
not here; these routes are for what the page asks for: a checkpoint of the
editor's code (while editing, named, or before the editor's code is
replaced), and reading, renaming, deleting and restoring them.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services import app_settings, checkpoints
from app.services.file_writer import guard_edit, write_model_source
from app.services.edit_lock import ModelIsViewOnly
from app.services.pnl_source_guard import PsyNeuLinkFileIsProtected

router = APIRouter()


HOSTED_NOTE = "Versions aren't kept on the shared hosted PsyNeuView."


def _status() -> dict:
    out = {
        **app_settings.get_checkpoints(),
        "available": checkpoints.available(),
        "folder": str(checkpoints.root_dir()),
        "error": checkpoints.last_error(),
    }
    if not out["available"]:
        # Off, and the one-time question counts as answered: never asked here.
        out.update(enabled=False, asked=True)
    return out


def _refuse_on_hosted() -> None:
    if not checkpoints.available():
        raise HTTPException(status_code=409, detail=HOSTED_NOTE)


class CheckpointSettingsRequest(BaseModel):
    enabled: Optional[bool] = None
    asked: Optional[bool] = None
    minutes: Optional[int] = None
    keep_all_hours: Optional[int] = None
    keep_hourly_days: Optional[int] = None
    keep_daily_days: Optional[int] = None
    max_mb: Optional[int] = None


@router.get("/settings/checkpoints")
async def get_checkpoint_settings():
    """The checkpoint settings, where they are kept, and the last error
    taking one (``null`` when there was none)."""
    return _status()


@router.post("/settings/checkpoints")
async def set_checkpoint_settings(request: CheckpointSettingsRequest):
    _refuse_on_hosted()
    try:
        app_settings.set_checkpoints(request.model_dump(exclude_none=True))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return _status()


@router.post("/checkpoints/error/clear")
async def clear_checkpoint_error():
    """The page has reported the error; the next one is reported again."""
    checkpoints.clear_error()
    return {"ok": True}


class CreateRequest(BaseModel):
    file_path: str
    source: str
    reason: str = "editing"
    name: Optional[str] = None
    built: Optional[bool] = None


@router.post("/checkpoints")
def create_checkpoint(request: CreateRequest):
    """Keep the editor's code as a checkpoint. Only while checkpoints are on,
    except a named version (Save a version…), which the user asked for."""
    _refuse_on_hosted()
    if request.reason not in checkpoints.REASONS:
        raise HTTPException(status_code=400, detail=f"Unknown reason: {request.reason}")
    if request.reason != "named" and not checkpoints.enabled():
        return {"created": False, "reason": "off"}
    if request.reason == "named" and not (request.name or "").strip():
        raise HTTPException(status_code=400, detail="A saved version needs a name.")
    try:
        made = checkpoints.create(
            request.file_path, request.source, reason=request.reason, name=request.name, built=request.built
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except OSError as e:
        checkpoints._note_error(e)
        raise HTTPException(status_code=507, detail=f"Couldn't keep a version: {e}")
    if made is None:
        return {"created": False, "reason": "protected"}
    return {"created": made.added, "checkpoint": checkpoints._public(made.entry)}


@router.get("/checkpoints")
def list_checkpoints(file_path: str):
    return checkpoints.list_checkpoints(file_path)


@router.get("/checkpoints/recovery")
def recovery_check(file_path: str):
    """What to offer when the model opens: unsaved edits newer than the file,
    or ``null``."""
    return {"checkpoint": checkpoints.recovery(file_path)}


class IdRequest(BaseModel):
    file_path: str
    id: str


@router.post("/checkpoints/recovery/decline")
def recovery_decline(request: IdRequest):
    checkpoints.decline_recovery(request.file_path, request.id)
    return {"ok": True}


@router.get("/checkpoints/item")
def get_checkpoint(file_path: str, id: str):
    """One checkpoint with its code, for the diff and for Restore (which puts
    the text in the editor; the file is written only by Save)."""
    try:
        return checkpoints.get(file_path, id)
    except KeyError:
        raise HTTPException(status_code=404, detail="That version isn't there any more.")


class RenameRequest(IdRequest):
    name: Optional[str] = None


@router.post("/checkpoints/rename")
def rename_checkpoint(request: RenameRequest):
    try:
        return checkpoints.rename(request.file_path, request.id, request.name)
    except KeyError:
        raise HTTPException(status_code=404, detail="That version isn't there any more.")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/checkpoints/delete")
def delete_checkpoint(request: IdRequest):
    try:
        checkpoints.delete(request.file_path, request.id)
    except KeyError:
        raise HTTPException(status_code=404, detail="That version isn't there any more.")
    return {"ok": True}


class FileRequest(BaseModel):
    file_path: str


@router.post("/checkpoints/delete-all")
def delete_all_checkpoints(request: FileRequest):
    return {"deleted": checkpoints.delete_all(request.file_path)}


class CopyRequest(IdRequest):
    #: Also bring the version's trained weights (off by default).
    weights: bool = False


@router.post("/checkpoints/open-copy")
def open_checkpoint_as_copy(request: CopyRequest):
    """Write a version as a new file beside the model, with its layout and
    element names (and trained weights, when asked); the page opens it."""
    def writer(target: Path, text: str) -> None:
        write_model_source(target, text, checkpoint=False)

    try:
        target = checkpoints.open_as_copy(request.file_path, request.id, writer, weights=request.weights)
    except KeyError:
        raise HTTPException(status_code=404, detail="That version isn't there any more.")
    except PsyNeuLinkFileIsProtected as e:
        raise HTTPException(status_code=409, detail=str(e))
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"Couldn't write the copy: {e}")
    return {"file_path": str(target)}


class RestoreSidecarsRequest(BaseModel):
    file_path: str
    #: The version whose sidecars to put back (Restore) …
    id: Optional[str] = None
    #: … or a stash a Restore returned (its Undo or Redo).
    stash: Optional[str] = None
    #: Also restore trained weights ("Also restore trained weights", off by default).
    weights: bool = False


@router.post("/checkpoints/restore-sidecars")
def restore_checkpoint_sidecars(request: RestoreSidecarsRequest):
    """Restore's other half (#722): the version's layout and element names
    (and trained weights, when asked) back beside the model. The code goes
    in the editor on the page. Returns stashes for Undo and Redo."""
    if (request.id is None) == (request.stash is None):
        raise HTTPException(status_code=400, detail="Give a version (id) or a stash, not both.")
    try:
        guard_edit(request.file_path)
    except (PsyNeuLinkFileIsProtected, ModelIsViewOnly) as e:
        raise HTTPException(status_code=409, detail=str(e))
    try:
        return checkpoints.restore_sidecars(
            request.file_path, checkpoint_id=request.id, stash_id=request.stash, weights=request.weights
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="That version isn't there any more.")
    except OSError as e:
        raise HTTPException(status_code=500, detail=f"Couldn't restore the layout: {e}")
