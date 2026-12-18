"""An older saved layout of a reference model is noticed, and answered (#524),
by contents rather than file dates (#861)."""

import json
import os
from pathlib import Path

import pytest

from app.services import reference_layout
from app.services.layout import save_layout, sidecar_path

OLD = {"version": 1, "positions": {"a": {"x": 0, "y": 0}, "b": {"x": 100, "y": 0}}, "editLock": "viewOnly"}
NEW = {"version": 1, "positions": {"a": {"x": 0, "y": 200}, "b": {"x": 100, "y": 0}}}
MINE = {"version": 1, "positions": {"a": {"x": 7, "y": 7}, "b": {"x": 100, "y": 0}}}


def _setup(tmp_path: Path, saved: dict, *, previous: list[dict] | None = None, saved_older: bool = True):
    model = tmp_path / "work" / "M.py"
    model.parent.mkdir()
    model.write_text("x = 1\n")
    saved_file = model.with_name("M.pnlview.json")
    saved_file.write_text(json.dumps(saved))
    shipped = tmp_path / "shipped"
    shipped.mkdir()
    bundled = shipped / "M.pnlview.json"
    bundled.write_text(json.dumps(NEW))
    (shipped / reference_layout.PREVIOUS_FILE).write_text(json.dumps({"M": previous if previous is not None else [OLD]}))
    t = bundled.stat().st_mtime
    os.utime(saved_file, (t - 86400, t - 86400) if saved_older else (t + 86400, t + 86400))
    return str(model), bundled, tmp_path / "answers"


def test_an_earlier_shipped_layout_is_noticed(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    info = reference_layout.check(model, bundled, answers)
    assert info is not None
    assert info["savedFile"].endswith("M.pnlview.json")
    assert info["savedAt"]
    assert info["reference"] == reference_layout.fingerprint(NEW)


def test_a_layout_of_the_users_own_is_not_questioned(tmp_path):
    model, bundled, answers = _setup(tmp_path, MINE)
    assert reference_layout.check(model, bundled, answers) is None


def test_dates_dont_matter_contents_do(tmp_path):
    """#861: a bundled layout newer by date but unchanged in contents makes no offer."""
    model, bundled, answers = _setup(tmp_path, OLD)
    reference_layout.record(model, bundled, answers)  # the user was given NEW, then made OLD their own
    os.utime(bundled, None)  # the build touched it
    assert reference_layout.check(model, bundled, answers) is None
    # Only when the reference's contents change is the user asked.
    bundled.write_text(json.dumps({**NEW, "positions": {"a": {"x": 5, "y": 5}}}))
    assert reference_layout.check(model, bundled, answers) is not None


def test_same_placement_is_not_noticed(tmp_path):
    model, bundled, answers = _setup(tmp_path, {**NEW, "viewport": {"x": 1, "y": 2, "zoom": 1}})
    assert reference_layout.check(model, bundled, answers) is None  # the viewport isn't placement
    (tmp_path / "b").mkdir()
    model, bundled, answers = _setup(tmp_path / "b", OLD, saved_older=False)
    assert reference_layout.check(model, bundled, answers) is not None  # a date never decides


def test_keep_mine_stops_asking_until_the_bundle_changes(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    assert reference_layout.answer(model, bundled, answers, "keep") == {}
    assert reference_layout.check(model, bundled, answers) is None
    assert json.loads(sidecar_path(model).read_text()) == OLD  # nothing changed
    bundled.write_text(json.dumps({**NEW, "positions": {"a": {"x": 5, "y": 5}}}))
    assert reference_layout.check(model, bundled, answers) is not None


def test_an_answer_recorded_before_861_still_counts(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    reference_layout._record(answers, str(sidecar_path(model)), reference_layout._digest(bundled))
    assert reference_layout.check(model, bundled, answers) is None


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


def test_use_still_works_after_a_layout_save(tmp_path):
    """#861: a drag (or Reset Custom Layout) saves the layout after the offer
    was made; the answer is for the offer the user saw, and still works."""
    model, bundled, answers = _setup(tmp_path, OLD)
    offer = reference_layout.check(model, bundled, answers)
    assert offer is not None
    save_layout(model, positions={"a": {"x": 1, "y": 1}, "b": {"x": 100, "y": 0}})
    assert reference_layout.check(model, bundled, answers) is None  # no longer an earlier shipped layout
    out = reference_layout.answer(model, bundled, answers, "use", offer["reference"])
    assert json.loads(sidecar_path(model).read_text())["positions"] == NEW["positions"]
    assert json.loads(sidecar_path(model, out["kept"]).read_text())["positions"]["a"] == {"x": 1, "y": 1}


def test_an_answer_for_a_reference_since_replaced_is_refused(tmp_path):
    model, bundled, answers = _setup(tmp_path, OLD)
    offer = reference_layout.check(model, bundled, answers)
    bundled.write_text(json.dumps({**NEW, "positions": {"a": {"x": 5, "y": 5}}}))
    with pytest.raises(reference_layout.StaleOffer):
        reference_layout.answer(model, bundled, answers, "use", offer["reference"])
    assert json.loads(sidecar_path(model).read_text()) == OLD


def test_every_bundled_layout_has_well_formed_history():
    """previous-layouts.json names only bundled models, and never lists the
    layout shipped now as an earlier one (that would hide a real change)."""
    shipped = Path(__file__).resolve().parents[1] / "reference_models"
    previous = json.loads((shipped / reference_layout.PREVIOUS_FILE).read_text())
    for name, layouts in previous.items():
        bundled = shipped / f"{name}.pnlview.json"
        assert bundled.is_file(), name
        now = reference_layout._placement(json.loads(bundled.read_text()))
        assert layouts and all(reference_layout._placement(p) != now for p in layouts), name


def test_the_route_answers_the_offer_the_user_saw_after_a_save(tmp_path, monkeypatch):
    """#861: "Use the updated layout" after a layout save used to be refused
    ("There is no updated reference layout to answer for")."""
    from fastapi.testclient import TestClient

    from app.api import routes
    from app.main import app

    model, bundled, answers = _setup(tmp_path, OLD)
    monkeypatch.setattr(routes, "_bundled_layout_for", lambda _p: bundled)
    monkeypatch.setattr(routes.working_copies, "working_copies_dir", lambda: answers)
    offer = routes._layout_update(model)
    assert offer is not None
    client = TestClient(app)
    assert client.post("/api/model/save-layout", json={"file_path": model, "positions": MINE["positions"]}).status_code == 200
    stale = client.post("/api/model/reference-layout", json={"file_path": model, "choice": "use"})
    assert stale.status_code == 409  # without the offer, there is nothing to answer for now
    resp = client.post("/api/model/reference-layout", json={"file_path": model, "choice": "use", "reference": offer["reference"]})
    assert resp.status_code == 200, resp.text
    assert json.loads(sidecar_path(model).read_text())["positions"] == NEW["positions"]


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
