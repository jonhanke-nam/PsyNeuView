"""Every item in the Components panel adds a working node, or is hidden with
a stated reason (#620, #619, #621, #618).

Each mechanism and composition the panel lists is added, through the same
server call the panel makes, to a fresh two-node model with the defaults the
panel writes; the model must then open without an error. An item the panel
doesn't add that way must say why:

- a function goes onto a mechanism (test_add_function_refused.py);
- a projection is made by clicking its receiver, then its sender (#618);
- ports aren't in the panel until it can add a port to a mechanism (#619);
- a developer-only item is listed only with Settings ▸ Developer on, since a
  model normally makes it itself (#620);
- an item this PsyNeuLink can't make (Angle while it isn't exported, a
  KohonenMechanism while its constructor fails, LeabraMechanism without the
  leabra package) is hidden, with the reason the server gives (#620, #621).

The list of items is read from the panel's own taxonomy
(``frontend/src/constants/pnlTypes.ts``), so a new item is tested as soon as
it is added.
"""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

PNL_TYPES = Path(__file__).resolve().parents[2] / "frontend" / "src" / "constants" / "pnlTypes.ts"

TWO_NODES = """import psyneulink as pnl

A = pnl.ProcessingMechanism(name='A', input_shapes=[1])
B = pnl.ProcessingMechanism(name='B', input_shapes=[1])

comp = pnl.Composition(name='comp')
comp.add_node(A)
comp.add_node(B)
comp.add_projection(sender=A, receiver=B)
"""

#: What the Parameter Estimation dialog asks for (#620), as a user would
#: answer it for the two-node model.
PEC_ANSWERS = {
    "parameters": '{("slope", A): [1, 2]}',
    "outcome_variables": "[B]",
    "optimization_function": "pnl.PECOptimizationFunction(method='differential_evolution')",
}

LEAF = re.compile(
    r'id: "(?P<top>\w+)\.[\w.]+", label: "[^"]*", def: \{ type: "(?P<type>\w+)", '
    r'(?:label: "[^"]*", )?color: "[^"]*", defaults: (?P<defaults>\{[^}]*\}), icon: "[^"]*"'
    r'(?P<dev>, developerOnly: true)?'
)


def _panel_items():
    text = PNL_TYPES.read_text()
    items = []
    for m in LEAF.finditer(text):
        defaults = dict(re.findall(r'(\w+): "([^"]*)"', m["defaults"]))
        items.append((m["top"], m["type"], defaults, bool(m["dev"])))
    return items


ITEMS = _panel_items()
NODE_ITEMS = [(t, d, dev) for top, t, d, dev in ITEMS if top in ("mechanisms", "compositions")]


def test_the_taxonomy_was_read():
    tops = {top for top, *_ in ITEMS}
    assert {"mechanisms", "projections", "compositions", "functions"} <= tops
    assert len(NODE_ITEMS) >= 30


@pytest.fixture(scope="module")
def unavailable():
    resp = client.get("/api/palette/availability")
    assert resp.status_code == 200, resp.text
    return resp.json()["unavailable"]


def test_unavailable_items_say_why(unavailable):
    known = {t for _, t, _, _ in ITEMS}
    for type_name, reason in unavailable.items():
        assert type_name in known, f"{type_name} isn't a panel item"
        assert type_name in reason and len(reason) > 30, reason
    # #621: hidden exactly while PsyNeuLink doesn't export it.
    import psyneulink as pnl
    assert ("Angle" in unavailable) == (not hasattr(pnl, "Angle"))


@pytest.mark.parametrize("type_name,defaults,developer_only", NODE_ITEMS, ids=[t for t, _, _ in NODE_ITEMS])
def test_each_mechanism_and_composition_adds_a_working_node(tmp_path, unavailable, type_name, defaults, developer_only):
    if developer_only:
        # Hidden unless Settings ▸ Developer is on, with its reason in the
        # tooltip (paletteText.ts DEVELOPER_ONLY_NOTE).
        pytest.skip(f"{type_name} is developer-only: a model normally makes it itself")
    if type_name in unavailable:
        pytest.skip(f"hidden: {unavailable[type_name]}")
    params = PEC_ANSWERS if type_name == "ParameterEstimationComposition" else defaults
    model = tmp_path / "two_nodes.py"
    model.write_text(TWO_NODES)
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(model),
        "changes": {
            "action": "add_node",
            "var_name": f"New_{type_name}_1",
            "type": type_name,
            "params": params,
            "composition": "comp",
        },
    })
    assert resp.status_code == 200, resp.text
    resp = client.post("/api/model/load", json={"file_path": str(model)})
    assert resp.status_code == 200, f"{type_name}: {resp.text[:600]}"
    loaded = resp.json()["model"]
    assert not loaded.get("error"), f"{type_name}: {loaded.get('error')}"


def test_developer_only_items_are_the_ones_a_model_makes_itself():
    dev = {t for _, t, _, d in ITEMS if d}
    assert dev == {
        "OptimizationControlMechanism", "LearningMechanism", "AutoAssociativeLearningMechanism",
        "KohonenLearningMechanism", "EMStorageMechanism",
    }


def test_ports_and_projections_are_not_added_as_nodes():
    """Ports are left out of the panel (#619) and a projection is made by its
    own route (#618), so neither goes through add_node."""
    sidebar = (PNL_TYPES.parents[1] / "components" / "graph" / "PaletteSidebar.tsx").read_text()
    assert 'PANEL_CATEGORIES' in (PNL_TYPES.read_text())
    assert '"ports"' not in re.search(r"PANEL_CATEGORIES[^;]*;", PNL_TYPES.read_text()).group(0)
    assert "addNodeToModel" not in sidebar, "the panel adds nothing itself; the graph places it"


def test_parameter_estimation_wraps_the_model_rather_than_joining_it(tmp_path):
    model = tmp_path / "two_nodes.py"
    model.write_text(TWO_NODES + "\nif __name__ == '__main__':\n    comp.run(inputs={A: [[1]]})\n")
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(model),
        "changes": {"action": "add_node", "var_name": "pec", "type": "ParameterEstimationComposition",
                    "params": PEC_ANSWERS, "composition": "comp"},
    })
    assert resp.status_code == 200, resp.text
    text = model.read_text()
    assert "comp.add_node(pec)" not in text
    assert "    model=comp," in text
    assert text.index("pec = pnl.ParameterEstimationComposition(") < text.index("if __name__")
    assert text.index("comp.add_projection(") < text.index("pec = pnl.")
