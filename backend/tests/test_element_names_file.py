"""The element-names file: ``.elements.yaml``, and the old ``.labels.yaml`` (#459).

PsyNeuLink's labels (``input_labels_dict``) own the word "labels", so the
sidecar that names the elements of a value became ``<model>.elements.yaml``.
The old name is read for good, and PsyNeuView never renames a user's file on
its own: a model that has only the old file keeps it, read and written where
it is. A new file gets the new name. Where both exist, the new one is used.
"""

from pathlib import Path

import yaml
from fastapi.testclient import TestClient

from app.api.routes import REFERENCE_DIR
from app.main import app
from app.services import working_copies
from app.services.labels import labels_path, load_labels, save_labels
from app.services.sidecar_index import (
    create_variant,
    list_settings,
    rename_variant,
)

OLD = {"node": {"element_names": ["old_a", "old_b"]}}
NEW = {"node": {"element_names": ["new_a", "new_b"]}}


def _model(tmp_path: Path) -> Path:
    m = tmp_path / "m.py"
    m.write_text("# model\n")
    return m


def _write(path: Path, data: dict) -> None:
    path.write_text(yaml.safe_dump(data, sort_keys=False))


def test_a_new_file_gets_the_new_name(tmp_path):
    m = _model(tmp_path)
    save_labels(str(m), NEW)
    written = labels_path(str(m))
    assert written.name == "m.elements.yaml" and written.exists()
    assert not list(tmp_path.rglob("*.labels.yaml"))
    assert load_labels(str(m)) == NEW


def test_an_old_file_is_read(tmp_path):
    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", OLD)
    assert load_labels(str(m)) == OLD
    assert [(e["name"], e["file"]) for e in list_settings(str(m))] == [("Default", "m.labels.yaml")]


def test_saving_keeps_writing_the_existing_old_file(tmp_path):
    """No silent rename: the user's file stays where and what it is."""
    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", OLD)
    save_labels(str(m), NEW)
    assert yaml.safe_load((tmp_path / "m.labels.yaml").read_text()) == NEW
    assert not (tmp_path / "m.elements.yaml").exists()
    assert labels_path(str(m)).name == "m.labels.yaml"


def test_the_new_file_wins_when_both_exist(tmp_path):
    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", OLD)
    _write(tmp_path / "m.elements.yaml", NEW)
    assert load_labels(str(m)) == NEW
    # One Default variant, the new file's; the old one is not listed twice.
    assert [(e["name"], e["file"]) for e in list_settings(str(m))] == [("Default", "m.elements.yaml")]
    save_labels(str(m), {"node": {"element_names": ["x"]}})
    assert yaml.safe_load((tmp_path / "m.labels.yaml").read_text()) == OLD  # untouched


def test_old_named_variants_are_read_and_keep_their_name_on_rename(tmp_path):
    m = _model(tmp_path)
    _write(tmp_path / "m.alt.labels.yaml", OLD)
    assert load_labels(str(m), "alt") == OLD
    assert "alt" in [e["name"] for e in list_settings(str(m))]
    rename_variant(str(m), "settings", "alt", "other")
    assert (tmp_path / "m.other.labels.yaml").exists()
    assert not (tmp_path / "m.other.elements.yaml").exists()
    assert load_labels(str(m), "other") == OLD


def test_a_new_variant_gets_the_new_name(tmp_path):
    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", OLD)
    create_variant(str(m), "settings", "fresh")
    assert (tmp_path / "m.fresh.elements.yaml").exists()


def test_a_copy_over_an_old_file_names_and_replaces_that_file(tmp_path):
    """Save a copy where the copy's old-named file already sits: the refusal
    names that file, and an overwrite replaces it rather than leaving it
    hidden behind a new ``.elements.yaml``."""
    from app.services import sidecar_copy

    m = _model(tmp_path)
    save_labels(str(m), NEW)
    dest = tmp_path / "out"
    dest.mkdir()
    (dest / "d.py").write_text("# copy\n")
    _write(dest / "d.labels.yaml", OLD)
    plan = sidecar_copy.plan(m, dest / "d.py")
    assert [p.name for p in sidecar_copy.existing_targets(plan)] == ["d.labels.yaml"]
    sidecar_copy.apply(plan, m, dest / "d.py")
    assert yaml.safe_load((dest / "d.labels.yaml").read_text()) == NEW
    assert not list(dest.rglob("d.elements.yaml"))
    assert load_labels(str(dest / "d.py")) == NEW


def test_the_old_value_labels_key_comes_back_as_written(tmp_path):
    """The backend returns the file as-is; the frontend resolver reads
    ``value_element_names`` first and ``value_labels`` after (labels.ts)."""
    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", {"LC": {"value_labels": ["gain", "v"]}})
    assert load_labels(str(m)) == {"LC": {"value_labels": ["gain", "v"]}}


def test_a_reference_working_copy_keeps_its_old_file():
    """A working copy made before #459 has ``stroop_reference_basic.labels.yaml``,
    maybe edited. Opening the model must not seed the shipped
    ``.elements.yaml`` beside it, which would hide the user's file."""
    name = "stroop_reference_basic"
    assert (REFERENCE_DIR / f"{name}.elements.yaml").exists()
    working = working_copies.reference_copies_dir() / f"{name}.py"
    working.write_text((REFERENCE_DIR / f"{name}.py").read_text())
    mine = {"word_input": {"element_names": ["mine_1", "mine_2"]}}
    _write(working.with_name(f"{name}.labels.yaml"), mine)
    try:
        r = TestClient(app).post("/api/reference-models/load", json={"name": name})
        assert r.status_code == 200, r.text
        assert r.json()["labels"] == mine
        assert not working.with_name(f"{name}.elements.yaml").exists()
    finally:
        for p in working.parent.glob(f"{name}.*"):
            p.unlink(missing_ok=True)


def test_a_fresh_reference_working_copy_gets_the_new_file():
    name = "stroop_reference_basic"
    working = working_copies.reference_copies_dir() / f"{name}.py"
    for p in working.parent.glob(f"{name}.*"):
        p.unlink(missing_ok=True)
    try:
        r = TestClient(app).post("/api/reference-models/load", json={"name": name})
        assert r.status_code == 200, r.text
        assert working.with_name(f"{name}.elements.yaml").exists()
        assert r.json()["labels"] == yaml.safe_load((REFERENCE_DIR / f"{name}.elements.yaml").read_text())
    finally:
        for p in working.parent.glob(f"{name}.*"):
            p.unlink(missing_ok=True)


def test_moving_sidecars_takes_an_old_named_file_along(tmp_path):
    """Changing where a model's sidecars live (#933) moves an old
    ``.labels.yaml`` with the rest, under its own name, and it is still read."""
    from app.services import sidecar_placement

    m = _model(tmp_path)
    _write(tmp_path / "m.labels.yaml", OLD)
    result = sidecar_placement.migrate(str(m), sidecar_placement.DOTFOLDER)
    assert "m.labels.yaml" in result["moved"]
    assert (tmp_path / ".psyneuview" / "m.labels.yaml").exists()
    assert not (tmp_path / "m.labels.yaml").exists()
    assert load_labels(str(m)) == OLD


# ── Names given in the Inspector (#827) ───────────────────────────────


def test_the_inspector_writes_one_ports_names_and_keeps_the_rest(tmp_path):
    """The Inspector sends the whole file with one port's names set: written as
    sent, the node's shorthand and other ports left as they were."""
    m = _model(tmp_path)
    save_labels(str(m), {"node": {"element_names": ["a", "b"], "output_ports": {"OutputPort-0": {"display_name": "Out"}}}})
    sent = {
        "node": {
            "element_names": ["a", "b"],
            "input_ports": {"InputPort-0": {"element_names": ["red_ink", ""]}},
            "output_ports": {"OutputPort-0": {"display_name": "Out"}},
        }
    }
    client = TestClient(app)
    resp = client.post("/api/model/save-labels", json={"file_path": str(m), "labels": sent})
    assert resp.status_code == 200
    assert resp.json()["labels"] == sent
    on_disk = yaml.safe_load(labels_path(str(m)).read_text())
    # A name left blank keeps its place.
    assert on_disk["node"]["input_ports"]["InputPort-0"]["element_names"] == ["red_ink", ""]
    assert on_disk["node"]["element_names"] == ["a", "b"]
    assert on_disk == load_labels(str(m))
    # Undo of the first names given: no file at all, as before.
    assert client.post("/api/model/save-labels", json={"file_path": str(m), "labels": {}}).status_code == 200
    assert not labels_path(str(m)).exists()
    assert m.read_text() == "# model\n"


def test_names_for_a_missing_model_are_refused(tmp_path):
    resp = TestClient(app).post("/api/model/save-labels", json={"file_path": str(tmp_path / "gone.py"), "labels": {"n": {}}})
    assert resp.status_code == 404
    assert list(tmp_path.iterdir()) == []


def test_a_written_file_keeps_its_opening_comments_and_one_line_lists(tmp_path):
    """Writing the file again keeps what a person wrote at its top, and the
    names stay on one line, so undoing a name gives back the file as it was."""
    m = _model(tmp_path)
    text = "# Names for m.py.\n#\n# Mine.\n\na:\n  element_names: [x, y]\n\nb:\n  element_names: [z]\n"
    path = labels_path(str(m))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    save_labels(str(m), load_labels(str(m)))
    assert path.read_text() == text
