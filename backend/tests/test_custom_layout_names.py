"""Custom layouts by name, in the graph toolbar's Custom ▾ (#607).

A custom layout's name is a label kept inside its file: the files on disk keep
their names, "Default" never has to be shown, and the default file can be
named too (#606 B13). Saves with no variant go to the layout on screen, and a
version brings back which layout was in use.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from app.services import app_settings, checkpoints
from app.services.layout import active_layout_variant, load_active_layout, save_layout
from app.services.sidecar_index import (
    VariantError,
    list_layouts,
    list_sidecars,
    new_layout,
    set_active,
    set_layout_label,
)


@pytest.fixture
def model(tmp_path) -> str:
    p = tmp_path / "proj" / "my_model.py"
    p.parent.mkdir(parents=True)
    p.write_text("import psyneulink as pnl\nA = pnl.TransferMechanism()\n")
    # One custom layout, as a model has once a node is moved.
    (p.parent / "my_model.pnlview.json").write_text(json.dumps({"positions": {"A": {"x": 1, "y": 2}}}))
    return str(p)


def test_a_second_layout_names_both_and_keeps_the_file_names(model):
    view = new_layout(model, "Talk version", {"A": {"x": 9, "y": 9}}, current_label="Original")
    layouts = view["layouts"]
    assert [(e["name"], e["label"]) for e in layouts] == [("Default", "Original"), ("Talk-version", "Talk version")]
    # The new one is shown; the first file is still the unsuffixed one.
    assert view["activeLayout"] == "Talk-version"
    folder = Path(model).parent
    assert (folder / "my_model.pnlview.json").exists()
    assert json.loads((folder / "my_model.Talk-version.pnlview.json").read_text())["positions"] == {"A": {"x": 9, "y": 9}}


def test_a_model_with_no_layout_file_yet_gets_both_named(model):
    # Just switched to Custom: nothing kept yet. Both layouts are made from the
    # positions on screen, the first under its own name (the e2e found this).
    Path(model).with_suffix(".pnlview.json").unlink()
    assert list_layouts(model) == []
    view = new_layout(model, "Talk version", {"A": {"x": 9, "y": 9}}, current_label="Original")
    assert [(e["name"], e["label"]) for e in view["layouts"]] == [("Default", "Original"), ("Talk-version", "Talk version")]
    assert view["activeLayout"] == "Talk-version"


def test_the_default_layout_can_be_renamed(model):
    set_layout_label(model, "Default", "Poster")
    assert list_layouts(model)[0]["label"] == "Poster"
    assert (Path(model).parent / "my_model.pnlview.json").exists()


def test_names_must_differ_and_not_be_blank(model):
    new_layout(model, "Talk", {}, current_label="Original")
    with pytest.raises(VariantError):
        set_layout_label(model, "Talk", "original")
    with pytest.raises(VariantError):
        new_layout(model, "  ", {})
    with pytest.raises(VariantError):
        new_layout(model, "Talk", {})


def test_a_save_without_a_variant_goes_to_the_layout_on_screen(model):
    new_layout(model, "Talk", {"A": {"x": 0, "y": 0}}, current_label="Original")
    assert active_layout_variant(model) == "Talk"
    save_layout(model, {"A": {"x": 5, "y": 5}}, variant=active_layout_variant(model))
    assert load_active_layout(model)["positions"] == {"A": {"x": 5, "y": 5}}
    # The first layout is untouched, and keeps its name through a save.
    set_active(model, "layout", "Default")
    assert load_active_layout(model)["positions"] == {"A": {"x": 1, "y": 2}}
    save_layout(model, {"A": {"x": 3, "y": 3}}, variant=active_layout_variant(model))
    assert list_layouts(model)[0]["label"] == "Original"


def test_a_version_brings_back_every_layout_and_which_was_in_use(model, tmp_path, monkeypatch):
    monkeypatch.setenv(checkpoints.CHECKPOINTS_DIR_ENV, str(tmp_path / "store"))
    monkeypatch.setattr(checkpoints, "run_in_background", False)
    monkeypatch.setattr(checkpoints, "_schedule_prune", lambda _real: None)
    checkpoints.clear_error()
    app_settings.set_checkpoints({"enabled": True})
    new_layout(model, "Talk", {"A": {"x": 0, "y": 0}}, current_label="Original")
    cp = checkpoints.create(model, Path(model).read_text(), reason="editing").entry
    assert "my_model.psyneuview.json" in cp["extras"]

    set_active(model, "layout", "Default")
    set_layout_label(model, "Talk", "Renamed")
    checkpoints.restore_sidecars(model, checkpoint_id=cp["id"])
    view = list_sidecars(model)
    assert view["activeLayout"] == "Talk"
    assert [e["label"] for e in view["layouts"]] == ["Original", "Talk"]


def test_undo_puts_a_layout_file_back_and_redo_removes_it(model):
    from app.services.sidecar_index import layout_file_state, put_layout_file

    new_layout(model, "Talk", {"A": {"x": 0, "y": 0}}, current_label="Original")
    before = layout_file_state(model, "Talk")
    assert before is not None
    view = put_layout_file(model, "Talk", None)
    assert [e["name"] for e in view["layouts"]] == ["Default"]
    view = put_layout_file(model, "Talk", before)
    assert [e["label"] for e in view["layouts"]] == ["Original", "Talk"]
    with pytest.raises(VariantError):
        put_layout_file(model, "../evil", "{}")
