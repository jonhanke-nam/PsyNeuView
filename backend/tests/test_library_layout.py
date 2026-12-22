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
        "libraryToken": None,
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


def test_saved_in_the_inline_view_it_writes_flat_positions_and_keeps_the_nested_views(tmp_path):
    """#976: saved in the inline view (nested compositions drawn open), the
    Library layout is the file's ``flatPositions``; the nested view's
    positions, lines and ports stay as they were. And the other way round."""
    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    nested = {
        "positions": {"a": {"x": 0, "y": 0}, "inner": {"x": 50, "y": 50}},
        "edgeRoutes": {"a->inner": [1, 2]},
        "portPositions": {"a": {"in": 0.5}},
    }
    bundled.write_text(json.dumps({"version": 1, "automaticBuiltIn": "showgraph", **nested}))

    out = library_layout.save(bundled, {"a": {"x": 10.4, "y": 20.6}, "b": {"x": 1, "y": 2}}, view="inline")

    assert out["previousRecorded"] is True
    saved = json.loads(bundled.read_text())
    assert saved == {
        "version": 1,
        "automaticBuiltIn": "showgraph",
        **nested,
        "flatPositions": {"a": {"x": 10, "y": 21}, "b": {"x": 1, "y": 2}},
    }
    assert json.loads((ref / reference_layout.PREVIOUS_FILE).read_text()) == {"M": [nested]}

    # Saved in the nested view, the inline view's layout stays.
    library_layout.save(bundled, {"a": {"x": 7, "y": 8}})
    saved = json.loads(bundled.read_text())
    assert saved["positions"] == {"a": {"x": 7, "y": 8}}
    assert saved["flatPositions"] == {"a": {"x": 10, "y": 21}, "b": {"x": 1, "y": 2}}
    assert "edgeRoutes" not in saved and "portPositions" not in saved

    with pytest.raises(ValueError):
        library_layout.save(bundled, {"a": {"x": 1, "y": 1}}, view="pytorch")


def test_the_route_saves_the_inline_views_positions(tmp_path, monkeypatch):
    """#976 through the API: ``flatPositions`` is the inline view's layout;
    one view at a time."""
    from fastapi.testclient import TestClient

    from app.api import routes
    from app.main import app

    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}}))
    model = tmp_path / "M.py"
    model.write_text("# a model\n")
    monkeypatch.setattr(routes, "_bundled_layout_for", lambda _p: bundled)

    client = TestClient(app)
    r = client.post("/api/model/save-library-layout", json={"file_path": str(model), "flatPositions": {"a": {"x": 3, "y": 4}}})
    assert r.status_code == 200, r.text
    saved = json.loads(bundled.read_text())
    assert saved["flatPositions"] == {"a": {"x": 3, "y": 4}}
    assert saved["positions"] == {"a": {"x": 0, "y": 0}}
    assert client.post("/api/model/save-library-layout", json={"file_path": str(model)}).status_code == 400


def test_a_shipped_inline_layout_is_given_to_a_model_with_none(tmp_path):
    """#976: a Library layout with both views' positions is given whole to a
    model with no layout of its own, so it opens on it in the inline view too."""
    from app.services.layout import load_layout

    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    shipped = {"version": 1, "positions": {"a": {"x": 0, "y": 0}}, "flatPositions": {"a": {"x": 5, "y": 6}}}
    bundled.write_text(json.dumps(shipped))
    model = tmp_path / "lib" / "M.py"
    model.parent.mkdir()
    model.write_text("# a model\n")

    assert reference_layout.seed(str(model), bundled) is True
    got = load_layout(str(model))
    assert got["flatPositions"] == shipped["flatPositions"]
    assert got["positions"] == shipped["positions"]


def test_a_library_model_on_its_shipped_layout_opens_in_automatic(tmp_path):
    """#985: a model given its Library layout opens in Automatic; a layout of
    the user's own, or a shipped file with ``opensOnLibraryLayout``, opens
    in Custom as before."""
    from app.services.layout import sidecar_path

    ref = _checkout(tmp_path)
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}}))
    model = tmp_path / "lib" / "M.py"
    model.parent.mkdir()
    model.write_text("# a model\n")

    assert library_layout.opens_in_automatic(str(model), bundled) is False  # no layout yet
    assert reference_layout.seed(str(model), bundled) is True
    assert library_layout.opens_in_automatic(str(model), bundled) is True

    # The #950 review's switch: open on the Library layout.
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 0, "y": 0}}, "opensOnLibraryLayout": True}))
    assert library_layout.opens_on_library_layout(bundled) is True
    assert library_layout.opens_in_automatic(str(model), bundled) is False

    # An earlier shipped layout, left untouched, is still the Library layout.
    bundled.write_text(json.dumps({"version": 1, "positions": {"a": {"x": 9, "y": 9}}}))
    (ref / reference_layout.PREVIOUS_FILE).write_text(json.dumps({"M": [{"positions": {"a": {"x": 0, "y": 0}}}]}))
    assert library_layout.opens_in_automatic(str(model), bundled) is True

    # Renamed by the user, though not moved: theirs now, opens as before.
    from app.services.sidecar_index import set_layout_label

    set_layout_label(str(model), "Default", "Talk version")
    assert library_layout.opens_in_automatic(str(model), bundled) is False
    set_layout_label(str(model), "Default", "Library layout")  # the name it had
    assert library_layout.opens_in_automatic(str(model), bundled) is True

    # The user's own positions open as before.
    sidecar_path(str(model)).write_text(json.dumps({"version": 1, "positions": {"a": {"x": 5, "y": 5}}}))
    assert library_layout.opens_in_automatic(str(model), bundled) is False


def test_a_layout_of_the_users_own_is_never_the_library_layout(tmp_path):
    """#991: a saved file the user moved by hand (the owner's case: dragged
    before #913 kept moves out of the Library layout) is "My layout", not the
    Library layout. Picking the Library layout writes it, as shipped, to a
    file of its own, and never changes the user's. A file equal to a shipped
    version is no layout of the user's own: it is the Library layout."""
    from app.services.layout import load_layout, sidecar_path

    ref = _checkout(tmp_path)
    shipped = {"version": 1, "positions": {"a": {"x": 0, "y": 0}, "b": {"x": 0, "y": 100}}}
    bundled = ref / "M.pnlview.json"
    bundled.write_text(json.dumps(shipped))
    model = tmp_path / "lib" / "M.py"
    model.parent.mkdir()
    model.write_text("# a model\n")
    mine = {"version": 1, "positions": {"a": {"x": 12.345678, "y": 3.14159}, "b": {"x": 0, "y": 100}}}
    sidecar_path(str(model)).parent.mkdir(parents=True, exist_ok=True)
    sidecar_path(str(model)).write_text(json.dumps(mine))
    before = sidecar_path(str(model)).read_text()

    assert library_layout.library_token(str(model), bundled) is None
    assert library_layout.has_own_layout(str(model), bundled) is True
    assert library_layout.opens_in_automatic(str(model), bundled) is False  # opens on "My layout"
    assert library_layout.status(bundled, str(model))["libraryToken"] is None

    view = library_layout.show(str(model), bundled)
    assert view["activeLayout"] == "Library"
    assert load_layout(str(model), "Library")["positions"] == shipped["positions"]
    assert load_layout(str(model), "Library")["label"] == library_layout.LIBRARY_LAYOUT_NAME
    assert sidecar_path(str(model)).read_text() == before  # the user's own, untouched
    assert library_layout.library_token(str(model), bundled) == "Library"
    # Picked again: the same file, nothing new.
    view = library_layout.show(str(model), bundled)
    assert [e["token"] for e in view["layouts"]] == ["Default", "Library"]

    # A file equal to a shipped version is no layout of the user's own.
    sidecar_path(str(model)).write_text(json.dumps(shipped))
    assert library_layout.library_token(str(model), bundled) == "Default"
    assert library_layout.has_own_layout(str(model), bundled) is False
    assert library_layout.opens_in_automatic(str(model), bundled) is True
    assert library_layout.show(str(model), bundled)["activeLayout"] == "Default"


def test_every_shipped_layout_opens_in_automatic_until_reviewed():
    """#985: no shipped Library layout is the default until the #950 review
    turns on ``opensOnLibraryLayout`` for it, by name, in this list."""
    reviewed: set[str] = set()
    ref = Path(__file__).resolve().parent.parent / "reference_models"
    for f in sorted(ref.glob("*.pnlview.json")):
        name = f.name.split(".", 1)[0]
        assert library_layout.opens_on_library_layout(f) is (name in reviewed), f.name
