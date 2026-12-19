"""Renaming a node, in the code and through the Inspector (#632).

The error came from PsyNeuLink: a component named ``''`` can't be removed from
its name registry, so ``clear_registry()`` raised for every later load in the
same worker. Renaming in the code editor passes through ``name=''`` the moment
the old name is selected and typed over. ``pnl_registry.clear_registries``
works around it; these tests cover the workaround, the rename routes on
reference models, and carrying name-keyed settings over to the new name.
"""

import json
import shutil
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from app.api import routes
from app.main import app
from app.services import name_carryover, pnl_registry

client = TestClient(app)
REFERENCE = Path(__file__).parent.parent / "reference_models"

SMALL = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='COLOR INPUT')
b = pnl.TransferMechanism(name='RESPONSE')
comp = pnl.Composition(name='comp', pathways=[a, b])
"""


@pytest.fixture
def work(tmp_path, monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", str(tmp_path))
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path)
    name_carryover._last_names.clear()
    return tmp_path


def _node_names(model: dict) -> set[str]:
    return {n.get("name") for c in model.get("compositions", []) for n in c.get("nodes", [])}


# -- the PsyNeuLink registry error, and the workaround -----------------------


def test_clear_registries_survives_an_empty_name():
    import psyneulink as pnl

    pnl.TransferMechanism(name="")
    pnl.TransferMechanism(name="kept", input_ports=[""])
    pnl_registry.clear_registries(pnl)
    pnl.clear_registry()  # and the registry is clean for the next clear
    m = pnl.TransferMechanism(name="kept")
    assert m.name == "kept"  # not "kept-1": the earlier one was removed


def test_typing_a_new_name_in_the_code_never_breaks_the_worker(work):
    """Select the old name, type the new one: every save loads, and so does a
    reload. Before the fix, every load after ``name=''`` failed with
    ``RegistryError: Must specify a name or component…``."""
    path = work / "typed_rename.py"
    path.write_text(SMALL)
    base = SMALL
    for typed in ["", "H", "HU", "HUE"]:
        source = SMALL.replace("name='COLOR INPUT'", f"name='{typed}'")
        r = client.post("/api/model/save-source", json={"file_path": str(path), "source": source, "base_source": base})
        base = source
        assert r.status_code == 200, r.text
        model = r.json()["model"]
        assert not model.get("error"), model.get("error")
        assert typed in _node_names(model) or typed == ""
    r = client.post("/api/model/load", json={"file_path": str(path)})
    assert r.status_code == 200, r.text
    assert "HUE" in _node_names(r.json()["model"])


# -- renaming through the Inspector on reference models ------------------------


@pytest.mark.parametrize(
    "model, var, old",
    [
        # Referenced by pathways and projections.
        ("Botvinick_conflict_monitoring_model.py", "color_input_layer", "COLOR INPUT"),
        # Monitored by the controller (an LC), in pathways.
        ("stroop_reference_with_lc.py", "decision", "decision"),
        # Named in scheduling conditions (BeforeNodes) inside a factory.
        ("Giallanza2024_ego_study2.py", "context_layer", "CONTEXT"),
    ],
)
def test_inspector_rename_on_reference_models(work, model, var, old):
    path = work / model
    shutil.copy(REFERENCE / model, path)
    loaded = client.post("/api/model/load", json={"file_path": str(path)}).json()["model"]
    existing = sorted(_node_names(loaded) - {None})
    assert old in existing
    r = client.post("/api/model/rename-node", json={
        "file_path": str(path), "var_name": var, "new_name": f"{old} renamed",
        "existing_names": existing, "current_name": old,
    })
    assert r.status_code == 200, r.text
    model_after = r.json()["model"]
    assert not model_after.get("error"), model_after.get("error")
    names = _node_names(model_after)
    assert f"{old} renamed" in names and old not in names


# -- carrying saved settings over to the new name ----------------------------


def _sidecars(work: Path) -> tuple[Path, Path, Path]:
    model = work / "carry.py"
    model.write_text(SMALL)
    layout = work / "carry.pnlview.json"
    layout.write_text(json.dumps({
        "version": 1,
        "positions": {"COLOR INPUT": {"x": 10, "y": 20}, "b": {"x": 1, "y": 2}},
        "edgeRoutes": {"COLOR INPUT||RESPONSE|": {"waypoints": [{"x": 5, "y": 5}]}},
        "valueViews": {"COLOR INPUT": {"as": "grid", "width": 2}},
        "nearLabels": {"COLOR INPUT": True},
    }))
    elements = work / "carry.elements.yaml"
    elements.write_text("# element names\n\nCOLOR INPUT:\n  element_names: [red, green]\n")
    return model, layout, elements


def _assert_carried(layout: Path, elements: Path, new: str):
    data = json.loads(layout.read_text())
    assert data["positions"] == {new: {"x": 10, "y": 20}, "b": {"x": 1, "y": 2}}
    assert list(data["edgeRoutes"]) == [f"{new}||RESPONSE|"]
    assert data["valueViews"] == {new: {"as": "grid", "width": 2}}
    assert data["nearLabels"] == {new: True}
    text = elements.read_text()
    assert text.startswith("# element names")
    assert yaml.safe_load(text) == {new: {"element_names": ["red", "green"]}}


def test_inspector_rename_carries_name_keyed_settings(work):
    model, layout, elements = _sidecars(work)
    r = client.post("/api/model/rename-node", json={
        "file_path": str(model), "var_name": "a", "new_name": "HUE",
        "existing_names": ["COLOR INPUT", "RESPONSE"], "current_name": "COLOR INPUT",
    })
    assert r.status_code == 200, r.text
    _assert_carried(layout, elements, "HUE")
    # The layout sent back with the rename is the carried one.
    assert "HUE" in r.json()["layout"]["positions"]


def test_code_rename_carries_settings_through_half_typed_names(work):
    model, layout, elements = _sidecars(work)
    base = SMALL
    for typed in ["", "H", "HUE"]:
        source = SMALL.replace("name='COLOR INPUT'", f"name='{typed}'")
        name_carryover.carry_over_edit(str(model), base, source)
        model.write_text(source)
        base = source
    _assert_carried(layout, elements, "HUE")


def test_keys_that_are_the_variable_stay(work):
    """``stroop_reference_basic`` keys positions by variable, and its
    variables equal its names: renaming must not move them."""
    model = work / "same.py"
    src = "import psyneulink as pnl\nx = pnl.TransferMechanism(name='x')\n"
    model.write_text(src)
    layout = work / "same.pnlview.json"
    layout.write_text(json.dumps({"version": 1, "positions": {"x": {"x": 1, "y": 1}}}))
    name_carryover.carry_over_edit(str(model), src, src.replace("name='x'", "name='y'"))
    assert json.loads(layout.read_text())["positions"] == {"x": {"x": 1, "y": 1}}
