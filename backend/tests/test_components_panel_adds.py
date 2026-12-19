"""Every item in the Components panel adds a working node, or is hidden with
a stated reason (#620, #619, #621, #618).

Each mechanism and composition the panel lists is added, through the same
server call the panel makes, to a fresh two-node model with the defaults the
panel writes; the model must then open without an error. An item the panel
doesn't add that way must say why:

- a function goes onto a mechanism (test_add_function_refused.py);
- a projection is made by clicking its receiver, then its sender (#618);
- ports aren't in the panel until it can add a port to a mechanism (#619);
- an advanced item (a part PsyNeuLink usually builds for you) is listed only
  with Show advanced components on, saying what usually creates it (#620);
- an item this PsyNeuLink can't make (a KohonenMechanism while its
  constructor fails) is hidden, with the reason the server gives (#620).

Angle isn't listed at all (#621): PsyNeuLink deprecated it for
HypersphericalToCartesian, which is. LeabraMechanism isn't either (#708):
it is deprecated in PsyNeuLink; models that use it still open and run.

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
    # PsyNeuLink up to 0.21.1 takes a bare list of values; its devel now
    # requires an explicit dictionary, and a range for a continuous solver
    # such as differential evolution (PEC_SPACES; #893).
    "parameters": '{("slope", A): [1, 2]}',
    "outcome_variables": "[B]",
    "optimization_function": "pnl.PECOptimizationFunction(method='differential_evolution')",
}

#: ``parameters`` written the way each PsyNeuLink wants it, keyed by the
#: form the server says it wants (``pec_parameter_spaces``, #893).
PEC_SPACES = {
    "list": '{("slope", A): [1, 2]}',
    "dict": '{("slope", A): {"bounds": (1, 2)}}',
}

LEAF = re.compile(
    r'id: "(?P<top>\w+)\.[\w.]+", label: "[^"]*", def: \{ type: "(?P<type>\w+)", '
    r'(?:label: "[^"]*", )?color: "[^"]*", defaults: (?P<defaults>\{[^}]*\}), icon: "[^"]*"'
    r'(?:, advanced: "(?P<adv>[^"]*)")?'
)


def _panel_items():
    text = PNL_TYPES.read_text()
    items = []
    for m in LEAF.finditer(text):
        defaults = dict(re.findall(r'(\w+): "([^"]*)"', m["defaults"]))
        items.append((m["top"], m["type"], defaults, m["adv"]))
    return items


ITEMS = _panel_items()
NODE_ITEMS = [(t, d, adv) for top, t, d, adv in ITEMS if top in ("mechanisms", "compositions")]


def test_the_taxonomy_was_read():
    tops = {top for top, *_ in ITEMS}
    assert {"mechanisms", "projections", "compositions", "functions"} <= tops
    assert len(NODE_ITEMS) >= 30


@pytest.fixture(scope="module")
def availability():
    resp = client.get("/api/palette/availability")
    assert resp.status_code == 200, resp.text
    return resp.json()


@pytest.fixture(scope="module")
def unavailable(availability):
    return availability["unavailable"]


def test_unavailable_items_say_why(unavailable):
    known = {t for _, t, _, _ in ITEMS}
    for type_name, reason in unavailable.items():
        assert type_name in known, f"{type_name} isn't a panel item"
        assert reason.startswith("Not available: ") and len(reason) > 40, reason


def _add_and_load(tmp_path, type_name, params):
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
    return resp.json()["model"]


@pytest.mark.parametrize("type_name,defaults,advanced", NODE_ITEMS, ids=[t for t, _, _ in NODE_ITEMS])
def test_each_mechanism_and_composition_adds_a_working_node(tmp_path, availability, unavailable, type_name, defaults,
                                                            advanced):
    if advanced:
        # Hidden unless Show advanced components is on, its tooltip saying
        # what usually creates it.
        pytest.skip(f"{type_name} is advanced: {advanced}")
    if type_name in unavailable:
        pytest.skip(f"hidden: {unavailable[type_name]}")
    params = defaults
    if type_name == "ParameterEstimationComposition":
        # Written the way the dialog tells this PsyNeuLink's users to (#893).
        params = {**PEC_ANSWERS, "parameters": PEC_SPACES[availability["pec_parameter_spaces"]]}
    loaded = _add_and_load(tmp_path, type_name, params)
    assert not loaded.get("error"), f"{type_name}: {loaded.get('error')}"


def test_advanced_items_are_the_parts_pnl_usually_builds():
    adv = {t: a for _, t, _, a in ITEMS if a}
    assert adv["LearningMechanism"] == "Usually created by Add learning to this pathway…"
    assert adv["OptimizationControlMechanism"] == "Usually created by Add a controller to this composition…"
    assert adv["EMStorageMechanism"] == "Created inside an EM Composition"
    assert set(adv) == {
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


def test_angle_is_not_listed_its_replacement_is():
    """#621: Angle is deprecated in PsyNeuLink (HypersphericalToCartesian
    replaces it) and left out of its exports, so the panel doesn't list it."""
    types = {t for _, t, _, _ in ITEMS}
    assert "Angle" not in types
    assert "HypersphericalToCartesian" in types


def test_leabra_is_not_listed():
    """#708: LeabraMechanism is deprecated in PsyNeuLink, so the panel leaves
    it out, as it does Angle (#621), and the runner no longer reports on it."""
    types = {t for _, t, _, _ in ITEMS}
    assert "LeabraMechanism" not in types
    assert "Leabra" not in PNL_TYPES.read_text()


def test_kohonen_is_a_pnl_bug_and_is_checked_each_time(unavailable):
    """#620: in PsyNeuLink 0.20.2 no KohonenMechanism can be made, with any
    arguments: its constructor passes on a ``params`` it never takes. That's
    PsyNeuLink's bug, not PsyNeuView's code writing. The runner checks each
    time, so it (and KohonenLearningMechanism, which one with learning makes)
    comes back when PsyNeuLink is fixed."""
    import psyneulink as pnl
    try:
        pnl.KohonenMechanism(name="kohonen_repro")
        broken = False
    except NameError as e:
        assert "params" in str(e)
        broken = True
    assert ("KohonenMechanism" in unavailable) == broken
    assert ("KohonenLearningMechanism" in unavailable) == broken
    if broken:
        assert "a PsyNeuLink 0.20 bug" in unavailable["KohonenMechanism"] or "bug" in unavailable["KohonenMechanism"]
