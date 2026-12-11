"""The checkpoint store (#722): de-duplication, atomic writes, pruning by
Time Machine's rules with a fixed clock, the size cap, named versions kept,
recovery and following a move."""

from __future__ import annotations

import gzip
import json
import os
import time
from pathlib import Path

import pytest

from app.services import app_settings, checkpoints


@pytest.fixture(autouse=True)
def store(tmp_path, monkeypatch):
    root = tmp_path / "store"
    monkeypatch.setenv(checkpoints.CHECKPOINTS_DIR_ENV, str(root))
    monkeypatch.setattr(checkpoints, "run_in_background", False)
    # Pruning is tested by calling it, with the clock where the test puts it.
    monkeypatch.setattr(checkpoints, "_schedule_prune", lambda _real: None)
    checkpoints.clear_error()
    app_settings.set_checkpoints({"enabled": True})
    return root


class Clock:
    def __init__(self, t: float):
        self.t = t

    def __call__(self) -> float:
        return self.t


@pytest.fixture
def clock(monkeypatch):
    # A fixed local noon, so day boundaries are where the test expects.
    c = Clock(time.mktime((2026, 12, 10, 12, 0, 0, 0, 0, -1)))
    monkeypatch.setattr(checkpoints, "_now", c)
    return c


@pytest.fixture
def model(tmp_path) -> Path:
    p = tmp_path / "proj" / "my_model.py"
    p.parent.mkdir()
    p.write_text("import psyneulink as pnl\nA = pnl.TransferMechanism()\n")
    return p


def test_root_is_beside_redirected_preferences(monkeypatch, tmp_path):
    monkeypatch.delenv(checkpoints.CHECKPOINTS_DIR_ENV)
    assert checkpoints.root_dir() == Path(os.environ["PSYNEUVIEW_CONFIG_FILE"]).parent / "checkpoints"


def test_key_is_by_path_and_never_in_the_project_folder(model, store):
    c = checkpoints.create(model, "x = 1\n", reason="editing")
    assert c and c.added
    d = checkpoints.model_dir(model)
    assert d.parent == store
    assert d.name.startswith("my_model-")
    assert not any(p.name != "my_model.py" for p in model.parent.iterdir())
    index = json.loads((d / "index.json").read_text())
    assert index["source_path"] == os.path.realpath(model)


def test_identical_content_is_stored_once_and_compressed(model, clock):
    a = checkpoints.create(model, "x = 1\n" * 200, reason="editing")
    clock.t += 10
    again = checkpoints.create(model, "x = 1\n" * 200, reason="editing")
    assert again.added is False and again.entry["id"] == a.entry["id"]
    # A named version of the same content is a new entry, but the same blob.
    clock.t += 10
    named = checkpoints.create(model, "x = 1\n" * 200, reason="named", name="before learning")
    assert named.added
    blobs = list((checkpoints.model_dir(model) / "blobs").iterdir())
    assert len(blobs) == 1
    assert len(blobs[0].read_bytes()) < 1200
    assert gzip.decompress(blobs[0].read_bytes()) == ("x = 1\n" * 200).encode()


def test_write_is_atomic_no_temporary_files_left(model):
    checkpoints.create(model, "a\n", reason="editing")
    leftovers = [p for p in checkpoints.model_dir(model).rglob("*") if p.name.endswith(".tmp")]
    assert leftovers == []


def test_a_failed_write_leaves_the_index_as_it_was(model, monkeypatch, clock):
    checkpoints.create(model, "a\n", reason="editing")
    before = (checkpoints.model_dir(model) / "index.json").read_bytes()

    def boom(*a, **k):
        raise OSError("disk full")

    clock.t += 5
    with monkeypatch.context() as m:
        m.setattr(checkpoints.os, "replace", boom)
        with pytest.raises(OSError):
            checkpoints.create(model, "b\n", reason="editing")
    assert (checkpoints.model_dir(model) / "index.json").read_bytes() == before


def test_before_replace_keeps_the_old_file_and_never_raises(model, monkeypatch):
    old = model.read_text()
    checkpoints.before_replace(model, "new\n", reason="save")
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    assert [c["reason"] for c in listed] == ["save"]
    assert checkpoints.get(model, listed[0]["id"])["source"] == old

    monkeypatch.setattr(checkpoints, "create", lambda *a, **k: (_ for _ in ()).throw(OSError("read-only")))
    checkpoints.before_replace(model, "newer\n", reason="save")  # no exception
    assert "read-only" in (checkpoints.last_error() or "")


def test_before_replace_does_nothing_when_off_or_unchanged(model):
    app_settings.set_checkpoints({"enabled": False})
    checkpoints.before_replace(model, "new\n", reason="save")
    assert checkpoints.list_checkpoints(model)["checkpoints"] == []
    app_settings.set_checkpoints({"enabled": True})
    checkpoints.before_replace(model, model.read_text(), reason="save")
    assert checkpoints.list_checkpoints(model)["checkpoints"] == []


def test_protected_pnl_files_are_never_stored(model, monkeypatch):
    monkeypatch.setattr(checkpoints, "is_protected", lambda p: True)
    assert checkpoints.create(model, "x\n", reason="editing") is None
    assert not checkpoints.model_dir(model).exists()


def test_extras_keep_the_layout_sidecar(model):
    (model.parent / "my_model.pnlview.json").write_text('{"nodes": {}}\n')
    c = checkpoints.create(model, "x\n", reason="editing")
    assert c.entry["extras"] == {"my_model.pnlview.json": c.entry["extras"]["my_model.pnlview.json"]}
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    assert listed[0]["extras"] == ["my_model.pnlview.json"]


def test_list_is_newest_first_with_the_size_of_each_change(model, clock):
    checkpoints.create(model, "a\nb\n", reason="editing")
    clock.t += 60
    checkpoints.create(model, "a\nB\nc\n", reason="save", built=False)
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    assert [c["reason"] for c in listed] == ["save", "editing"]
    assert listed[0]["change"] == {"added": 2, "removed": 1}
    assert listed[0]["built"] is False
    assert listed[1]["change"] == {"added": 2, "removed": 0, "first": True}


def test_rename_and_delete(model, clock):
    a = checkpoints.create(model, "a\n", reason="editing").entry
    clock.t += 1
    b = checkpoints.create(model, "b\n", reason="editing").entry
    assert checkpoints.rename(model, a["id"], "  first  ")["name"] == "first"
    checkpoints.delete(model, b["id"])
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    assert [c["id"] for c in listed] == [a["id"]]
    assert len(list((checkpoints.model_dir(model) / "blobs").iterdir())) == 1
    with pytest.raises(KeyError):
        checkpoints.get(model, b["id"])


def test_delete_all(model, clock):
    for i in range(3):
        clock.t += 1
        checkpoints.create(model, f"{i}\n", reason="editing", name="kept" if i == 0 else None)
    assert checkpoints.delete_all(model) == 3
    assert checkpoints.list_checkpoints(model)["checkpoints"] == []
    assert not checkpoints.model_dir(model).exists()


# ── Pruning: Time Machine's rules ──────────────────────────────────────

HOUR = 3600
DAY = 86400


def _entries(now: float, ages: list[float], named: set[int] = frozenset()) -> list[dict]:
    out = [
        {"id": f"e{i}", "at": now - age, "name": "n" if i in named else None, "hash": f"h{i}"}
        for i, age in enumerate(ages)
    ]
    return sorted(out, key=lambda e: e["at"])


RULES = {"keep_all_hours": 1, "keep_hourly_days": 1, "keep_daily_days": 30, "max_mb": 100}


def test_plan_keeps_everything_from_the_last_hour():
    now = time.mktime((2026, 12, 10, 12, 0, 0, 0, 0, -1))
    es = _entries(now, [10, 300, 900, 3000])
    assert len(checkpoints.plan_prune(es, now, RULES)) == 4


def test_plan_keeps_one_per_hour_for_a_day():
    now = time.mktime((2026, 12, 10, 12, 0, 0, 0, 0, -1))
    # Two in the same clock hour, 3 h ago; one 5 h ago.
    t3 = now - 3 * HOUR
    bucket_start = (t3 // HOUR) * HOUR
    es = [
        {"id": "a", "at": bucket_start + 100, "name": None, "hash": "a"},
        {"id": "b", "at": bucket_start + 2000, "name": None, "hash": "b"},
        {"id": "c", "at": now - 5 * HOUR, "name": None, "hash": "c"},
        {"id": "new", "at": now - 10, "name": None, "hash": "n"},
    ]
    es.sort(key=lambda e: e["at"])
    kept = {e["id"] for e in checkpoints.plan_prune(es, now, RULES)}
    assert kept == {"b", "c", "new"}  # the newer of the two in that hour


def test_plan_keeps_one_per_day_for_thirty_days_then_none():
    now = time.mktime((2026, 12, 10, 12, 0, 0, 0, 0, -1))
    day3 = time.mktime((2026, 12, 7, 0, 0, 0, 0, 0, -1))
    es = [
        {"id": "d3-morning", "at": day3 + 9 * HOUR, "name": None, "hash": "1"},
        {"id": "d3-evening", "at": day3 + 20 * HOUR, "name": None, "hash": "2"},
        {"id": "d40", "at": now - 40 * DAY, "name": None, "hash": "3"},
        {"id": "d40-named", "at": now - 40 * DAY + 5, "name": "keep me", "hash": "4"},
        {"id": "new", "at": now - 10, "name": None, "hash": "5"},
    ]
    es.sort(key=lambda e: e["at"])
    kept = {e["id"] for e in checkpoints.plan_prune(es, now, RULES)}
    assert kept == {"d3-evening", "d40-named", "new"}


def test_plan_always_keeps_the_newest_even_when_old():
    now = time.mktime((2026, 12, 10, 12, 0, 0, 0, 0, -1))
    es = _entries(now, [400 * DAY, 300 * DAY])
    kept = checkpoints.plan_prune(es, now, RULES)
    assert [e["id"] for e in kept] == ["e1"]


def test_prune_applies_the_settings_and_removes_blobs(model, clock):
    app_settings.set_checkpoints({"keep_daily_days": 2})
    start = clock.t
    for i in range(5):
        clock.t = start - (5 - i) * DAY
        checkpoints.create(model, f"v{i}\n", reason="editing")
    clock.t = start
    checkpoints.create(model, "now\n", reason="editing")
    removed = checkpoints.prune(model)
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    # Kept: the newest; 1 day ago (the hourly day); 2 and 3 days ago (the two
    # daily days after it). 4 and 5 days ago are past 1 h + 1 day + 2 days.
    assert removed == 2
    assert [checkpoints.get(model, c["id"])["source"] for c in listed] == ["now\n", "v4\n", "v3\n", "v2\n"]
    assert len(list((checkpoints.model_dir(model) / "blobs").iterdir())) == 4


def test_size_cap_drops_oldest_unnamed_first_and_keeps_named(model, clock, monkeypatch):
    # Incompressible content, ~40 KB each.
    def noise(i: int) -> str:
        return os.urandom(30_000).hex()[: 40_000] + f"\n{i}\n"

    app_settings.set_checkpoints({"max_mb": 10})
    monkeypatch.setattr(checkpoints, "settings", lambda: {**app_settings.get_checkpoints(), "max_mb": 0})
    ids = []
    for i in range(4):
        clock.t += 1
        c = checkpoints.create(model, noise(i), reason="editing", name="named" if i == 1 else None)
        ids.append(c.entry["id"])
    # A cap of 0 MB: everything unnamed goes except the newest.
    checkpoints.prune(model)
    left = [c["id"] for c in checkpoints.list_checkpoints(model)["checkpoints"]]
    assert left == [ids[3], ids[1]]


def test_size_cap_in_megabytes(model, clock, monkeypatch):
    rules = {**app_settings.get_checkpoints(), "max_mb": 1}
    monkeypatch.setattr(checkpoints, "settings", lambda: rules)
    for i in range(30):  # ~30 × 60 KB compressed (random hex compresses ~2×)
        clock.t += 1
        checkpoints.create(model, os.urandom(60_000).hex() + "\n", reason="editing")
    checkpoints.prune(model)
    listed = checkpoints.list_checkpoints(model)
    assert listed["bytes"] <= 1024 * 1024
    assert 5 <= len(listed["checkpoints"]) < 30


# ── Recovery ───────────────────────────────────────────────────────────


def test_recovery_offers_unsaved_edits_newer_than_the_file(model, clock):
    os.utime(model, (clock.t - 100, clock.t - 100))
    c = checkpoints.create(model, "unsaved edit\n", reason="editing").entry
    assert checkpoints.recovery(model)["id"] == c["id"]
    checkpoints.decline_recovery(model, c["id"])
    assert checkpoints.recovery(model) is None


def test_no_recovery_when_the_file_is_newer_or_the_same_or_not_editing(model, clock):
    os.utime(model, (clock.t + 100, clock.t + 100))
    checkpoints.create(model, "older edit\n", reason="editing")
    assert checkpoints.recovery(model) is None
    os.utime(model, (clock.t - 100, clock.t - 100))
    clock.t += 1
    checkpoints.create(model, model.read_text(), reason="editing")
    assert checkpoints.recovery(model) is None
    clock.t += 1
    checkpoints.create(model, "kept before a save\n", reason="save")
    assert checkpoints.recovery(model) is None


# ── Following a move ───────────────────────────────────────────────────


def test_follow_move_and_folder_move(model, tmp_path, clock):
    checkpoints.create(model, "a\n", reason="editing")
    new = tmp_path / "elsewhere" / "renamed.py"
    new.parent.mkdir()
    assert checkpoints.follow_move(model, new)
    assert checkpoints.list_checkpoints(new)["checkpoints"]
    assert checkpoints.list_checkpoints(model)["checkpoints"] == []

    moved_dir = tmp_path / "moved"
    assert checkpoints.follow_folder_move(new.parent, moved_dir) == 1
    assert checkpoints.list_checkpoints(moved_dir / "renamed.py")["checkpoints"]


def test_a_model_moved_outside_psyneuview_is_followed_by_content(model, tmp_path, clock):
    checkpoints.create(model, "before\n", reason="editing")
    clock.t += 1
    checkpoints.create(model, model.read_text(), reason="editing")
    new = tmp_path / "other" / "same_model.py"
    new.parent.mkdir()
    model.rename(new)
    listed = checkpoints.list_checkpoints(new)
    assert len(listed["checkpoints"]) == 2
    index = json.loads((checkpoints.model_dir(new) / "index.json").read_text())
    assert index["previous_paths"] == [os.path.realpath(model)]


def test_open_as_copy_writes_beside_the_model_without_overwriting(model, clock):
    c = checkpoints.create(model, "old version\n", reason="editing").entry

    def writer(target: Path, text: str) -> None:
        target.write_text(text)

    first = checkpoints.open_as_copy(model, c["id"], writer)
    second = checkpoints.open_as_copy(model, c["id"], writer)
    assert first.parent == model.parent and second.parent == model.parent
    assert first != second
    assert first.read_text() == "old version\n"
    assert first.name.startswith("my_model_version_2026_12_10_")
    assert second.name.endswith("_2.py")


def test_settings_default_off_and_ranges_checked():
    app_settings.set_checkpoints({"enabled": False})
    s = app_settings.get_checkpoints()
    assert s == {
        "enabled": False, "asked": False, "minutes": 5, "keep_all_hours": 1,
        "keep_hourly_days": 1, "keep_daily_days": 30, "max_mb": 100,
    }
    assert app_settings.set_checkpoints({"minutes": 60, "asked": True})["minutes"] == 60
    for bad in ({"minutes": 0}, {"minutes": 61}, {"max_mb": 5}, {"enabled": "yes"}, {"colour": 1}):
        with pytest.raises(ValueError):
            app_settings.set_checkpoints(bad)


# ── Restoring the layout with the code (owner decision 1) ──────────────


def _sidecars(model: Path) -> dict[str, Path]:
    return {
        "layout": model.parent / "my_model.pnlview.json",
        "names": model.parent / "my_model.elements.yaml",
        "weights": model.parent / "my_model.weights.yaml",
    }


def test_restore_brings_back_layout_and_names_not_weights_unless_asked(model, clock):
    f = _sidecars(model)
    f["layout"].write_text('{"positions": "old"}\n')
    f["names"].write_text("old names\n")
    f["weights"].write_text("old weights\n")
    cp = checkpoints.create(model, "x\n", reason="editing").entry
    assert sorted(cp["extras"]) == ["my_model.elements.yaml", "my_model.pnlview.json", "my_model.weights.yaml"]
    f["layout"].write_text('{"positions": "new"}\n')
    f["names"].write_text("new names\n")
    f["weights"].write_text("new weights\n")

    out = checkpoints.restore_sidecars(model, checkpoint_id=cp["id"])
    assert sorted(out["written"]) == ["my_model.elements.yaml", "my_model.pnlview.json"]
    assert f["layout"].read_text() == '{"positions": "old"}\n'
    assert f["names"].read_text() == "old names\n"
    assert f["weights"].read_text() == "new weights\n"

    # Undo puts back what was there; Redo the restored files again.
    checkpoints.restore_sidecars(model, stash_id=out["undo"])
    assert f["layout"].read_text() == '{"positions": "new"}\n'
    assert f["names"].read_text() == "new names\n"
    checkpoints.restore_sidecars(model, stash_id=out["redo"])
    assert f["layout"].read_text() == '{"positions": "old"}\n'

    checkpoints.restore_sidecars(model, checkpoint_id=cp["id"], weights=True)
    assert f["weights"].read_text() == "old weights\n"


def test_undo_of_a_restore_removes_a_layout_that_was_not_there(model, clock):
    f = _sidecars(model)
    f["layout"].write_text("v1\n")
    cp = checkpoints.create(model, "x\n", reason="editing").entry
    f["layout"].unlink()
    out = checkpoints.restore_sidecars(model, checkpoint_id=cp["id"])
    assert f["layout"].read_text() == "v1\n"
    checkpoints.restore_sidecars(model, stash_id=out["undo"])
    assert not f["layout"].exists()


def test_open_as_copy_brings_the_layout_renamed_for_the_copy(model, clock):
    f = _sidecars(model)
    f["layout"].write_text("layout\n")
    f["weights"].write_text("w\n")
    cp = checkpoints.create(model, "x\n", reason="editing").entry

    def writer(target: Path, text: str) -> None:
        target.write_text(text)

    copy = checkpoints.open_as_copy(model, cp["id"], writer)
    assert (copy.parent / f"{copy.stem}.pnlview.json").read_text() == "layout\n"
    assert not (copy.parent / f"{copy.stem}.weights.yaml").exists()
    copy2 = checkpoints.open_as_copy(model, cp["id"], writer, weights=True)
    assert (copy2.parent / f"{copy2.stem}.weights.yaml").read_text() == "w\n"


def test_restore_refuses_a_path_outside_the_model_folder(model, clock):
    assert checkpoints._inside(model.parent, "../escape.pnlview.json") is None
    assert checkpoints._inside(model.parent, "/etc/x.pnlview.json") is None
    assert checkpoints._inside(model.parent, ".psyneuview/my_model.pnlview.json") is not None


def test_stashes_keep_their_blobs_through_pruning(model, clock):
    f = _sidecars(model)
    f["layout"].write_text("a\n")
    cp = checkpoints.create(model, "x\n", reason="editing").entry
    f["layout"].write_text("b\n")
    out = checkpoints.restore_sidecars(model, checkpoint_id=cp["id"])
    checkpoints.prune(model)
    checkpoints.restore_sidecars(model, stash_id=out["undo"])
    assert f["layout"].read_text() == "b\n"


# ── The newest version is always kept (owner decision 3) ───────────────


def test_prune_keeps_a_models_only_version_however_old(model, clock):
    start = clock.t
    clock.t = start - 400 * DAY
    checkpoints.create(model, "ancient\n", reason="editing")
    clock.t = start
    assert checkpoints.prune(model) == 0
    listed = checkpoints.list_checkpoints(model)["checkpoints"]
    assert [checkpoints.get(model, c["id"])["source"] for c in listed] == ["ancient\n"]


# ── Hosted mode (owner decision 6) ─────────────────────────────────────


def test_hosted_mode_keeps_nothing(model, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_DEPLOYMENT_MODE", "hosted")
    assert checkpoints.available() is False
    assert checkpoints.enabled() is False  # though the setting says on
    checkpoints.before_replace(model, "new\n", reason="save")
    assert checkpoints.list_checkpoints(model)["checkpoints"] == []
