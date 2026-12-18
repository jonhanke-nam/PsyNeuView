"""An older saved layout of a reference model is noticed, and answered (#524)."""

import json
import os
from pathlib import Path

from app.services import reference_layout
from app.services.layout import sidecar_path

OLD = {"version": 1, "positions": {"a": {"x": 0, "y": 0}, "b": {"x": 100, "y": 0}}, "editLock": "viewOnly"}
NEW = {"version": 1, "positions": {"a": {"x": 0, "y": 200}, "b": {"x": 100, "y": 0}}}


def _setup(tmp_path: Path, saved: dict, *, saved_older: bool = True):
    model = tmp_path / "work" / "M.py"
    model.parent.mkdir()
    model.write_text("x = 1\n")
    saved_file = model.with_name("M.pnlview.json")
    saved_file.write_text(json.dumps(saved))
    bundled = tmp_path / "M.pnlview.json"
    bundled.write_text(json.dumps(NEW))
    t = bundled.stat().st_mtime
    os.utime(saved_file, (t - 86400, t - 86400) if saved_older else (t + 86400, t + 86400))
    return str(model), bundled, tmp_path / "answers"


def test_older_different_layout_is_noticed(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    info = reference_layout.check(model, bundled, answers)
    assert info is not None
    assert info["savedFile"].endswith("M.pnlview.json")
    assert info["savedAt"]


def test_same_placement_or_newer_save_is_not(tmp_path):
    model, bundled, answers = _setup(tmp_path, {**NEW, "viewport": {"x": 1, "y": 2, "zoom": 1}})
    assert reference_layout.check(model, bundled, answers) is None  # the viewport isn't placement
    (tmp_path / "b").mkdir()
    model, bundled, answers = _setup(tmp_path / "b", OLD, saved_older=False)
    assert reference_layout.check(model, bundled, answers) is None  # saved after it shipped: the user's choice


def test_keep_mine_stops_asking_until_the_bundle_changes(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    assert reference_layout.answer(model, bundled, answers, "keep") == {}
    assert reference_layout.check(model, bundled, answers) is None
    assert json.loads(sidecar_path(model).read_text()) == OLD  # nothing changed
    bundled.write_text(json.dumps({**NEW, "positions": {"a": {"x": 5, "y": 5}}}))
    assert reference_layout.check(model, bundled, answers) is not None


def test_use_keeps_mine_as_a_named_layout(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    out = reference_layout.answer(model, bundled, answers, "use")
    kept = out["kept"]
    assert kept.startswith("Mine-")
    backup = json.loads(sidecar_path(model, kept).read_text())
    assert backup["positions"] == OLD["positions"] and backup["name"] == kept
    now = json.loads(sidecar_path(model).read_text())
    assert now["positions"] == NEW["positions"]
    assert now["editLock"] == "viewOnly"  # not placement: carried over
    assert reference_layout.check(model, bundled, answers) is None


def test_seed_gives_a_model_without_a_layout_the_bundled_one(tmp_path):
    """#860: a Library model declared as a Reference Model opens on its layout."""
    model = tmp_path / "lib" / "M.py"
    model.parent.mkdir()
    model.write_text("x = 1\n")
    bundled = tmp_path / "M.pnlview.json"
    bundled.write_text(json.dumps({**NEW, "name": "Default"}))
    assert reference_layout.seed(str(model), bundled) is True
    seeded = json.loads(sidecar_path(str(model)).read_text())
    assert seeded["positions"] == NEW["positions"] and "name" not in seeded
    # A layout of the user's own is never replaced.
    sidecar_path(str(model)).write_text(json.dumps(OLD))
    assert reference_layout.seed(str(model), bundled) is False
    assert json.loads(sidecar_path(str(model)).read_text()) == OLD


def test_seed_leaves_a_model_with_named_layouts_alone(tmp_path):
    model = tmp_path / "lib" / "M.py"
    model.parent.mkdir()
    model.write_text("x = 1\n")
    named = sidecar_path(str(model), "Mine")
    named.parent.mkdir(parents=True, exist_ok=True)
    named.write_text(json.dumps({**OLD, "name": "Mine"}))
    bundled = tmp_path / "M.pnlview.json"
    bundled.write_text(json.dumps(NEW))
    assert reference_layout.seed(str(model), bundled) is False
    assert not sidecar_path(str(model)).exists()
