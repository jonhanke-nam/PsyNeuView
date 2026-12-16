"""Every bundled model, written as MDF and read back the way a user does it (#765).

XOR Learning couldn't be exported as JSON, and nothing said so until someone
tried. This exports every demo and reference model through the app's own
routes in both formats, imports each file, and runs the original and the copy
on the same inputs: the results must be the same.

A model that can't come back the same is listed in ``CANNOT`` with the part
and the reason the export dialog gives, which must be what it really says. A
model that starts to work, or stops, fails here.
"""
import json
import os
import re
from pathlib import Path

import numpy as np
import pytest
import yaml
from fastapi.testclient import TestClient

from app.api import routes
from app.main import app

BACKEND = Path(__file__).parents[2]
MODELS = [p for d in ("demos", "reference_models") for p in sorted((BACKEND / d).glob("*.py"))]

OWN_FUNCTION = "a Python function of "
NO_LEARNING = "learning: the imported model has no learning pathways, so it can't be trained"

# PsyNeuLink can't write these at all: what the refusal says.
CANNOT_WRITE = {
    "ego_coffee_shop": f"COMBINED SCORES computes with {OWN_FUNCTION}",
    "episodic_memory": f"COMBINED SCORES computes with {OWN_FUNCTION}",
    "Giallanza2024_ego_study2": f"COMBINED SCORES computes with {OWN_FUNCTION}",
    "scheduling_demo": "Its schedule uses BeforeNode",
}
# Written, but PsyNeuLink can't read the file back: what the dialog says.
CANNOT_READ = {
    "customization": f"my_wave_mech uses {OWN_FUNCTION}",
    "Kalanthroff_PCTC_2018": f"uses {OWN_FUNCTION}",
    "GilzenratModel": "The file can't be read back into PsyNeuLink",
    "Nieuwenhuis2005Model": "The file can't be read back into PsyNeuLink",
}
# Read back without its learning; running it still gives the same results.
LOSES_LEARNING = {"td_learning", "xor_learning", "MontagueDayanSejnowski96"}
# Read back, but it runs differently: what the dialog says.
RUNS_DIFFERENTLY = {
    "hebbian_learning": "feature_layer: integrator_function rate 1 here, 0.5 after import",
    "stroop_reference_with_lc": "LC: not in the imported model",
}
# #82: a nested Composition is refused on import, and the dialog warns from the graph.
NESTED = {"nested_compositions"}
# Their noise is drawn again on every run, so no two runs agree.
RANDOM = {"dynamics_of_execution", "neural_network_with_ddm"}
# Only which way each decision goes is drawn; how long it takes isn't.
RANDOM_CHOICE = {"elaborate_configurations"}

# Some models draw their first weights as they are built: the same ones each time.
SEED = (
    "import numpy as _np, psyneulink as _pnl\n"
    "_np.random.seed(7); _pnl.core.globals.utilities.set_global_seed(7)\n"
)

# About 4 minutes on 4 cores: once per pull request is enough.
pytestmark = pytest.mark.skipif(
    os.environ.get("PSYNEUVIEW_ASSISTANT_EXPERIMENTAL") == "1", reason="runs in the job without the assistant"
)

client = TestClient(app)


def _post(route, **body):
    return client.post(f"/api/model/{route}", json=body)


def _composition(path):
    loaded = _post("load", file_path=str(path))
    assert loaded.status_code == 200, loaded.text
    return loaded.json()["model"]["compositions"][0]["varName"]


def _input_nodes(path):
    resp = _post("input-nodes", file_path=str(path), composition_name=_composition(path))
    assert resp.status_code == 200, resp.text
    return resp.json()["inputNodes"]


def _plain(name):
    return re.sub(r"\W", "_", name)


def _inputs(nodes):
    """Three trials of fixed inputs for each input node, by its plain name."""
    out = {}
    for k, node in enumerate(nodes):
        sizes = [int(np.prod(port["shape"])) for port in node["ports"]]
        trials = [
            [[((k + i + 2 * j + 3 * t) % 5) / 4 for i in range(size)] for j, size in enumerate(sizes)]
            for t in range(3)
        ]
        out[_plain(node["name"])] = trials if len(sizes) > 1 else [trial[0] for trial in trials]
    return out


def _flat(value):
    return [x for v in value for x in _flat(v)] if isinstance(value, list) else [value]


def _run(path, inputs):
    """Each trial's results for the same inputs, whichever copy of the model it is."""
    nodes = _input_nodes(path)
    assert sorted(_plain(n["name"]) for n in nodes) == sorted(inputs)
    resp = _post(
        "run", file_path=str(path), composition_name=_composition(path),
        inputs={n["varName"]: inputs[_plain(n["name"])] for n in nodes},
    )
    assert resp.status_code == 200, resp.text
    return np.array([_flat(trial["output"]) for trial in resp.json()["results"]], dtype=float)


def _import(name, fmt, content):
    return client.post("/api/model/import-mdf", files={"file": (f"{name}_{fmt}.mdf.{fmt}", content)})


@pytest.mark.parametrize("model", MODELS, ids=lambda p: p.stem)
def test_export_then_import(model, tmp_path, monkeypatch):
    monkeypatch.setattr(routes, "get_default_save_dir", lambda: tmp_path / "imported")
    name = model.stem
    path = tmp_path / model.name
    path.write_text(SEED + model.read_text())

    gaps = _post("mdf-gaps", file_path=str(path)).json()["gaps"]
    said = [line for g in gaps if g["issue"] == 765 for line in g["items"]]
    exported = {fmt: _post("export-mdf", file_path=str(path), fmt=fmt) for fmt in ("json", "yaml")}

    if name in CANNOT_WRITE:
        assert len(said) == 1 and CANNOT_WRITE[name] in said[0]
        for resp in exported.values():
            assert resp.status_code == 400
            assert resp.json()["detail"] == said[0]
        return

    texts = {}
    for fmt, resp in exported.items():
        assert resp.status_code == 200, f"{fmt}: {resp.text}"
        texts[fmt] = resp.text
    json.loads(texts["json"])
    # Plain YAML, which any tool can read: no Python objects in it.
    yaml.safe_load(texts["yaml"])

    imported = {fmt: _import(name, fmt, text) for fmt, text in texts.items()}
    if name in NESTED:
        for resp in imported.values():
            assert resp.status_code == 400 and "nested Composition" in resp.json()["detail"]
        return
    if name in CANNOT_READ:
        assert len(said) == 1 and CANNOT_READ[name] in said[0]
        for resp in imported.values():
            assert resp.status_code == 400 or resp.json()["model"]["error"]
        return

    for fmt, resp in imported.items():
        assert resp.status_code == 200, f"{fmt}: {resp.text}"
        assert not resp.json()["model"].get("error"), f"{fmt}: {resp.json()['model']['error']}"
    if name in LOSES_LEARNING:
        assert said == [NO_LEARNING]
    elif name in RUNS_DIFFERENTLY:
        assert RUNS_DIFFERENTLY[name] in said
    else:
        assert said == []

    inputs = _inputs(_input_nodes(path))
    before = _run(path, inputs)
    for fmt, resp in imported.items():
        after = _run(resp.json()["file_path"], inputs)
        assert before.shape == after.shape, fmt
        if name in RANDOM_CHOICE:
            before, after = np.abs(before), np.abs(after)
        same = np.allclose(before, after, atol=1e-6)
        if name in RUNS_DIFFERENTLY:
            assert not same, f"{name} now runs the same: take it off the list"
        elif name not in RANDOM:
            assert same, f"{fmt}:\n{before}\nbecame\n{after}"
