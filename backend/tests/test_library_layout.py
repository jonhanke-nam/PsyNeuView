"""Save as this model's Library layout… (#913): a developer writes the
arrangement into PsyNeuView's own shipped file, in a checkout only, and the
layout it replaces is kept so users with it untouched are offered the new one."""

import json
from pathlib import Path

import pytest

from app.services import library_layout, reference_layout


def _checkout(tmp_path: Path) -> Path:
    """A stand-in checkout: <root>/.git and <root>/backend/reference_models/."""
    (tmp_path / ".git").mkdir()
    ref = tmp_path / "backend" / "reference_models"
    ref.mkdir(parents=True)
    return ref


def test_save_writes_the_shipped_file_and_keeps_the_old_one(tmp_path):
    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}}))
    assert library_layout.status(bundled) == {
        "shipped": True, "file": "backend/reference_models/M.pnlview.json", "canSave": True, "reason": None,
    }

    out = library_layout.save(bundled, {"a": {"x": 10.4, "y": 20.6}, "b": {"x": 1, "y": 2}})

    assert out == {"file": "backend/reference_models/M.pnlview.json", "previousRecorded": True}
    assert json.loads(bundled.read_text()) == {"version": 1, "positions": {"a": {"x": 10, "y": 21}, "b": {"x": 1, "y": 2}}}
    previous = json.loads((ref / reference_layout.PREVIOUS_FILE).read_text())
    assert previous == {"M": [{"positions": {"a": {"x": 0, "y": 0}}}]}
    # Saved again unchanged: nothing more to keep.
    assert library_layout.save(bundled, {"a": {"x": 10, "y": 21}, "b": {"x": 1, "y": 2}})["previousRecorded"] is False


def test_refused_outside_a_checkout(tmp_path):
    ref = tmp_path / "backend" / "reference_models"
    ref.mkdir(parents=True)
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}}))
    got = library_layout.status(bundled)
    assert got["shipped"] is True and got["canSave"] is False
    assert "isn't running from a checkout" in got["reason"]
    with pytest.raises(PermissionError):
        library_layout.save(bundled, {"a": {"x": 5, "y": 5}})
    assert json.loads(bundled.read_text())["positions"] == {"a": {"x": 0, "y": 0}}


def test_a_model_without_a_library_layout(tmp_path):
    assert library_layout.status(None)["shipped"] is False
    assert library_layout.status(tmp_path / "missing.pnlview.json")["canSave"] is False


def test_bad_positions_are_refused(tmp_path):
    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    bundled.write_text("{}")
    with pytest.raises(ValueError):
        library_layout.save(bundled, {"a": {"x": "left"}})


def test_the_route_writes_only_psyneuviews_file(tmp_path, monkeypatch):
    """Through the API: the shipped file changes; the model file and the
    folder it was opened from (a PsyNeuLink clone, say) don't."""
    from fastapi.testclient import TestClient

    from app.api import routes
    from app.main import app

    (tmp_path / "pnv").mkdir()
    ref = _checkout(tmp_path / "pnv")
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}}))
    clone = tmp_path / "psyneulink" / "library"
    clone.mkdir(parents=True)
    model = clone / "M.py"
    model.write_text("# a model\n")
    before = sorted(p.name for p in clone.iterdir())
    monkeypatch.setattr(routes, "_bundled_layout_for", lambda _p: bundled)

    client = TestClient(app)
    got = client.get("/api/model/library-layout", params={"file_path": str(model)}).json()
    assert got["shipped"] and got["canSave"]
    r = client.post("/api/model/save-library-layout", json={"file_path": str(model), "positions": {"a": {"x": 3, "y": 4}}})
    assert r.status_code == 200, r.text
    assert json.loads(bundled.read_text())["positions"] == {"a": {"x": 3, "y": 4}}
    assert sorted(p.name for p in clone.iterdir()) == before
    assert model.read_text() == "# a model\n"


def test_an_automatic_style_saved_with_the_model_survives_layout_saves(tmp_path):
    """#914 Save with this model: kept in the model's layout file, and a drag
    (which rewrites the file from a whitelist) doesn't drop it."""
    from app.services.layout import automatic_style, load_layout, save_layout, set_automatic_style

    model = tmp_path / "m.py"
    model.write_text("# a model\n")
    style = {"id": "s1", "name": "Wide", "basedOn": "layered", "rowGap": 200}
    set_automatic_style(str(model), style)
    save_layout(str(model), {"a": {"x": 1, "y": 2}})
    assert automatic_style(str(model)) == style
    assert load_layout(str(model))["positions"] == {"a": {"x": 1, "y": 2}}
    set_automatic_style(str(model), None)
    assert automatic_style(str(model)) is None
    assert load_layout(str(model))["positions"] == {"a": {"x": 1, "y": 2}}


def test_ego_keeps_show_graph_for_its_automatic(tmp_path):
    """The owner's choice 2 (#913): EGO's shipped layout names show_graph's
    arrangement for its Automatic, so the inline view, where the layout's
    nested positions don't apply, opens as it did before Standard. No other
    shipped layout names one; a position save keeps it."""
    from app.services.layout import automatic_builtin, save_layout

    ref = Path(__file__).resolve().parent.parent / "reference_models"
    named = {p.name: json.loads(p.read_text()).get("automaticBuiltIn") for p in ref.glob("*.pnlview.json")}
    assert {k: v for k, v in named.items() if v} == {"Giallanza2024_ego_study2.pnlview.json": "showgraph"}

    model = tmp_path / "m.py"
    model.write_text("")
    (tmp_path / "m.pnlview.json").write_text(json.dumps({"version": 1, "positions": {}, "automaticBuiltIn": "showgraph"}))
    assert automatic_builtin(str(model)) == "showgraph"
    save_layout(str(model), positions={"a": {"x": 1, "y": 2}})
    assert automatic_builtin(str(model)) == "showgraph"
    (tmp_path / "m.pnlview.json").write_text(json.dumps({"version": 1, "automaticBuiltIn": "sideways"}))
    assert automatic_builtin(str(model)) is None
