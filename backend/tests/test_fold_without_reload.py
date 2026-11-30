"""Folding a composition redraws from a kept description, not a load (#467).

The page keeps each load's description of the model for its view, and a load
in the flattened or PyTorch view also brings the nested description
(``nestedView``), since folding there shows the model nested. What is drawn
must be what a load would draw, so:

- the nested description a flattened or PyTorch load brings is the same as a
  nested load's, for every reference model and the nested demo;
- a model that nests nothing brings none (the views agree);
- the fingerprint the load carries is the one ``/model/redraw-check`` gives
  while nothing has changed, and a different one once the file, a ``.py``
  file beside it, or the model runner changes.
"""

import json
import os
import tempfile
from pathlib import Path

import pytest

from app.services import build_fingerprint
from app.services.introspector import load_and_introspect

BACKEND = Path(__file__).resolve().parents[1]
REFERENCE_MODELS = sorted((BACKEND / "reference_models").glob("*.py"))
NESTED_DEMO = BACKEND / "demos" / "nested_compositions.py"
EGO = BACKEND / "reference_models" / "Giallanza2024_ego_study2.py"


def _sorted(items):
    return sorted((_steady(i) for i in items), key=lambda i: json.dumps(i, sort_keys=True, default=str))


def _steady(x):
    """A description less what differs between any two loads of one file.

    PsyNeuLink numbers each new random seed from a counter that runs on
    across loads, and lists some things in no fixed order: the scheduler's
    consideration sets, the scheduling conditions (and the conditions an
    All or Any combines), and the projections to
    and from a composition's interface nodes. Two loads of the same file
    differ in these, so a redraw may too.
    """
    if isinstance(x, dict):
        out = {}
        for k, v in x.items():
            if k == "seed":
                continue
            if k == "considerationQueue" and isinstance(v, list):
                out[k] = [sorted(map(str, s)) if isinstance(s, list) else s for s in v]
                continue
            if k in ("basicConditions", "children") and isinstance(v, list):
                out[k] = _sorted(v)
                continue
            if k == "cim" and isinstance(v, dict):
                out[k] = {**_steady(v), "projections": _sorted(v.get("projections") or [])}
                continue
            out[k] = _steady(v)
        return out
    if isinstance(x, list):
        return [_steady(v) for v in x]
    return x


def _same(a, b) -> bool:
    dump = lambda v: json.dumps(_steady(v), sort_keys=True, default=str)  # noqa: E731
    return dump(a) == dump(b)


@pytest.mark.parametrize("path", [*REFERENCE_MODELS, NESTED_DEMO], ids=lambda p: p.stem)
def test_a_flattened_load_brings_the_nested_description_a_nested_load_gives(path):
    flat = load_and_introspect(str(path), flat=True)
    nests = any(c.get("childCompositions") for c in flat["compositions"])
    if not nests:
        assert "nestedView" not in flat, "a model that nests nothing needs no second description"
        return
    nested = load_and_introspect(str(path), flat=False)
    assert "nestedView" not in nested
    assert _same(flat["nestedView"]["compositions"], nested["compositions"])
    assert _same(flat["nestedView"]["diagnostics"], nested["diagnostics"])
    # Everything else the page draws from is the same in both views.
    for key in ("lineMap", "showGraphShapes", "showGraphEdges", "inputSets"):
        assert _same(flat.get(key), nested.get(key)), key
    assert flat["buildFingerprint"] == nested["buildFingerprint"]


@pytest.mark.parametrize("view", ["flat", "pytorch"])
def test_describing_it_nested_too_leaves_the_view_asked_for_as_it_was(view):
    from app.services.sandbox import run_in_sandbox

    params = {"file_path": str(EGO), view: True}
    alone = run_in_sandbox("introspect", params)
    with_nested = run_in_sandbox("introspect", {**params, "also_nested": True})
    assert "nestedView" in with_nested
    assert _same(with_nested["compositions"], alone["compositions"])
    assert _same(with_nested["diagnostics"], alone["diagnostics"])


def test_a_pytorch_load_brings_the_nested_description_too():
    pytorch = load_and_introspect(str(EGO), pytorch=True)
    nested = load_and_introspect(str(EGO), flat=False)
    assert _same(pytorch["nestedView"]["compositions"], nested["compositions"])


def test_the_fingerprint_changes_with_the_file_its_folder_and_the_runner():
    with tempfile.TemporaryDirectory() as folder:
        model = Path(folder) / "model.py"
        model.write_text("import psyneulink as pnl\na = pnl.ProcessingMechanism(name='a')\nc = pnl.Composition(pathways=[a])\n")
        loaded = load_and_introspect(str(model))
        first = loaded["buildFingerprint"]
        assert first == build_fingerprint.fingerprint(str(model)), "unchanged: the check agrees with the load"

        model.write_text(model.read_text() + "# a comment\n")
        assert build_fingerprint.fingerprint(str(model)) != first, "the file changed"
        second = build_fingerprint.fingerprint(str(model))

        helper = Path(folder) / "helper.py"
        helper.write_text("X = 1\n")
        assert build_fingerprint.fingerprint(str(model)) != second, "a helper beside it appeared"
        third = build_fingerprint.fingerprint(str(model))
        os.utime(helper, ns=(1, 1))
        assert build_fingerprint.fingerprint(str(model)) != third, "the helper changed"
        fourth = build_fingerprint.fingerprint(str(model))

        build_fingerprint.bump_generation()
        assert build_fingerprint.fingerprint(str(model)) != fourth, "the model runner restarted"


def test_a_load_that_fails_carries_no_fingerprint():
    with tempfile.NamedTemporaryFile(suffix=".py", delete=False, mode="w") as f:
        f.write("import psyneulink as pnl\nthis is not python\n")
        path = f.name
    try:
        assert "buildFingerprint" not in load_and_introspect(path)
    finally:
        Path(path).unlink(missing_ok=True)


def test_redraw_check_returns_the_fingerprint_and_the_saved_layout():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)
    with tempfile.TemporaryDirectory() as folder:
        model = Path(folder) / "model.py"
        model.write_text("import psyneulink as pnl\na = pnl.ProcessingMechanism(name='a')\nc = pnl.Composition(pathways=[a])\n")
        resp = client.post("/api/model/redraw-check", json={"file_path": str(model)})
        assert resp.status_code == 200
        body = resp.json()
        assert body["fingerprint"] == build_fingerprint.fingerprint(str(model))
        assert {"layout", "labels", "bundle", "sidecars"} <= body.keys()
        assert client.post("/api/model/redraw-check", json={"file_path": str(model) + ".gone"}).status_code == 404
