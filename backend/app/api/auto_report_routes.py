"""Automatic problem reports (#796), step A: Settings ▸ Developer ▸ Automatic
problem reports, the question, and "See what would be sent".

Nothing is sent: these routes answer PsyNeuView's own page, with the fixed
list, the person's choice, and what a report would hold now.
"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.services.auto_reports import build, choice, fields

router = APIRouter()


class AutoReportsRequest(BaseModel):
    on: Optional[bool] = None
    asked: Optional[bool] = None


def _status() -> dict:
    return {**choice.get(), "available": choice.available(), "list": fields.described()}


def _only_where_available() -> None:
    if not choice.available():
        raise HTTPException(status_code=403, detail="Automatic problem reports aren't available on a shared PsyNeuView")


@router.get("/settings/automatic-reports")
def get_automatic_reports():
    """The choice (off by default), and the fixed list of what a report may hold."""
    return _status()


@router.post("/settings/automatic-reports")
def set_automatic_reports(request: AutoReportsRequest):
    """Turn it on or off, or note that the question was answered."""
    _only_where_available()
    choice.change(on=request.on, asked=request.asked)
    return _status()


@router.post("/settings/automatic-reports/new-id")
def new_automatic_reports_id():
    """Replace the random ID, so later reports can't be joined to earlier ones."""
    _only_where_available()
    if not choice.get()["on"]:
        raise HTTPException(status_code=409, detail="There is no ID while automatic reports are off")
    choice.change(new_id=True)
    return _status()


@router.get("/settings/automatic-reports/preview")
def preview_automatic_report():
    """What has been sent (nothing, always, in this step), and what a report
    would hold now."""
    _only_where_available()
    return {"sent": [], "would_send": build.report()}
