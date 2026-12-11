"""The checkpoint routes (#722): settings, create (while editing and named),
list, get, rename, delete, delete all, recovery and open as a copy."""

from __future__ import annotations

import os
import time

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import checkpoints

client = TestClient(app)


@pytest.fixture
def model(tmp_path, monkeypatch):
    monkeypatch.setenv(checkpoints.CHECKPOINTS_DIR_ENV, str(tmp_path / "store"))
    monkeypatch.setattr(checkpoints, "run_in_background", False)
    p = tmp_path / "routes_722.py"
    p.write_text("x = 1\n")
    return str(p)


def test_settings_default_off_and_validated(model):
    s = client.get("/api/settings/checkpoints").json()
    assert s["enabled"] is False and s["asked"] is False and s["minutes"] == 5
    assert s["folder"].endswith("store")
    r = client.post("/api/settings/checkpoints", json={"enabled": True, "asked": True, "minutes": 2})
    assert r.status_code == 200 and r.json()["minutes"] == 2
    assert client.post("/api/settings/checkpoints", json={"minutes": 0}).status_code == 400


def test_editing_checkpoints_only_while_on_but_named_always(model):
    r = client.post("/api/checkpoints", json={"file_path": model, "source": "x = 2\n"}).json()
    assert r == {"created": False, "reason": "off"}
    named = client.post("/api/checkpoints", json={
        "file_path": model, "source": "x = 2\n", "reason": "named", "name": "before learning",
    }).json()
    assert named["created"] and named["checkpoint"]["name"] == "before learning"
    assert client.post("/api/checkpoints", json={
        "file_path": model, "source": "x\n", "reason": "named", "name": " ",
    }).status_code == 400
    client.post("/api/settings/checkpoints", json={"enabled": True})
    r = client.post("/api/checkpoints", json={"file_path": model, "source": "x = 3\n", "built": False}).json()
    assert r["created"] and r["checkpoint"]["built"] is False
    assert client.post("/api/checkpoints", json={"file_path": model, "source": "x\n", "reason": "nope"}).status_code == 400


def test_list_get_rename_delete_and_delete_all(model):
    client.post("/api/settings/checkpoints", json={"enabled": True})
    a = client.post("/api/checkpoints", json={"file_path": model, "source": "a\n"}).json()["checkpoint"]
    b = client.post("/api/checkpoints", json={"file_path": model, "source": "b\n"}).json()["checkpoint"]
    listed = client.get("/api/checkpoints", params={"file_path": model}).json()
    assert [c["id"] for c in listed["checkpoints"]] == [b["id"], a["id"]]
    got = client.get("/api/checkpoints/item", params={"file_path": model, "id": a["id"]}).json()
    assert got["source"] == "a\n"
    assert client.post("/api/checkpoints/rename", json={"file_path": model, "id": a["id"], "name": "first"}).json()["name"] == "first"
    assert client.post("/api/checkpoints/delete", json={"file_path": model, "id": b["id"]}).status_code == 200
    assert client.get("/api/checkpoints/item", params={"file_path": model, "id": b["id"]}).status_code == 404
    assert client.post("/api/checkpoints/delete-all", json={"file_path": model}).json() == {"deleted": 1}
    assert client.get("/api/checkpoints", params={"file_path": model}).json()["checkpoints"] == []


def test_recovery_then_decline(model):
    client.post("/api/settings/checkpoints", json={"enabled": True})
    old = time.time() - 600
    os.utime(model, (old, old))
    cp = client.post("/api/checkpoints", json={"file_path": model, "source": "unsaved\n"}).json()["checkpoint"]
    offer = client.get("/api/checkpoints/recovery", params={"file_path": model}).json()["checkpoint"]
    assert offer["id"] == cp["id"]
    client.post("/api/checkpoints/recovery/decline", json={"file_path": model, "id": cp["id"]})
    assert client.get("/api/checkpoints/recovery", params={"file_path": model}).json()["checkpoint"] is None


def test_open_as_copy_writes_a_new_file_beside_the_model(model):
    client.post("/api/settings/checkpoints", json={"enabled": True})
    cp = client.post("/api/checkpoints", json={"file_path": model, "source": "old = 1\n"}).json()["checkpoint"]
    r = client.post("/api/checkpoints/open-copy", json={"file_path": model, "id": cp["id"]})
    assert r.status_code == 200, r.text
    copy = r.json()["file_path"]
    assert os.path.dirname(copy) == os.path.dirname(os.path.realpath(model))
    assert open(copy).read() == "old = 1\n"
    assert open(model).read() == "x = 1\n"


def test_hosted_mode_is_off_never_asks_and_refuses(model, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_DEPLOYMENT_MODE", "hosted")
    s = client.get("/api/settings/checkpoints").json()
    assert s["available"] is False and s["enabled"] is False and s["asked"] is True
    assert client.post("/api/settings/checkpoints", json={"enabled": True}).status_code == 409
    r = client.post("/api/checkpoints", json={"file_path": model, "source": "x\n", "reason": "named", "name": "n"})
    assert r.status_code == 409
    assert "hosted" in r.json()["detail"]


def test_restore_sidecars_route(model, tmp_path):
    client.post("/api/settings/checkpoints", json={"enabled": True})
    layout = tmp_path / "routes_722.pnlview.json"
    layout.write_text("old\n")
    cp = client.post("/api/checkpoints", json={"file_path": model, "source": "v\n"}).json()["checkpoint"]
    layout.write_text("new\n")
    r = client.post("/api/checkpoints/restore-sidecars", json={"file_path": model, "id": cp["id"]})
    assert r.status_code == 200, r.text
    assert layout.read_text() == "old\n"
    client.post("/api/checkpoints/restore-sidecars", json={"file_path": model, "stash": r.json()["undo"]})
    assert layout.read_text() == "new\n"
    assert client.post("/api/checkpoints/restore-sidecars", json={"file_path": model}).status_code == 400
