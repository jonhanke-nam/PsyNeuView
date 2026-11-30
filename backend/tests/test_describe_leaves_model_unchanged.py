"""Describing a model doesn't change it (#489).

Each time PsyNeuLink analyses a composition's graph it rebuilds the interface
(CIM) ports. For EGO, whose nested EM sends STATE [RETRIEVED] both out of EGO
and to a node inside it, that makes EGO's output interface port and its
projection from EM again and then removes them, leaving the dead projection in
EM's list of projections: EM went from 39 projections to 40, and up by one with
every further description in the same load (the nested, flattened and PyTorch
views, show_graph's looks). What the page was sent then depended on how many
times the model had been described.
"""

import json
from pathlib import Path

import pytest

REFERENCE_MODELS = Path(__file__).parent.parent / "reference_models"
EGO = REFERENCE_MODELS / "Giallanza2024_ego_study2.py"

# The smallest model that shows it: inner's output node b also feeds c in
# outer, while inner's other output node d leaves outer.
NESTED = """import psyneulink as pnl
a = pnl.ProcessingMechanism(name='a')
b = pnl.ProcessingMechanism(name='b')
d = pnl.ProcessingMechanism(name='d')
c = pnl.ProcessingMechanism(name='c')
inner = pnl.Composition(name='inner', pathways=[[a, b], [a, d]])
outer = pnl.Composition(name='outer')
outer.add_nodes([inner, c])
outer.add_projection(pnl.MappingProjection(sender=b, receiver=c))
"""


def _load(path: Path):
    import psyneulink as pnl

    from app.services import sandbox_worker as sw

    pnl.clear_registry()
    return sw.load_module(str(path))


def _tree(comp):
    import psyneulink as pnl

    yield comp
    for node in comp.nodes:
        if isinstance(node, pnl.Composition):
            yield from _tree(node)


def _counts(comp):
    return {c.name: len(c.projections) for c in _tree(comp)}


def _text(description):
    return json.dumps(description, sort_keys=True, default=str)


@pytest.fixture(scope="module")
def ego():
    if not EGO.exists():
        pytest.skip("EGO reference model not present")
    return _load(EGO).EGO_comp


def test_describing_ego_twice_gives_the_same_description(ego):
    from app.services.sandbox_worker import serialize_composition

    first = serialize_composition("EGO_comp", ego, {}, {}, {})
    second = serialize_composition("EGO_comp", ego, {}, {}, {})
    assert _text(second) == _text(first)


def test_every_description_in_a_load_leaves_ems_projections_as_built(ego):
    import psyneulink as pnl

    from app.services import sandbox_worker as sw

    built = _counts(ego)
    for view in ({}, {"flat": True}, {"pytorch": True}, {}):
        sw.serialize_composition("EGO_comp", ego, {}, {}, {}, **view)
    # show_graph analyses the graph itself, whatever its state.
    for show_nested in ("nested", False):
        sw._show_graph_source(pnl, ego, {"show_controller": True, "show_learning": False,
                                         "show_cim": False, "show_nested": show_nested})
    assert _counts(ego) == built


def test_the_description_sends_no_dead_interface_projections(ego):
    """The projections EM's list kept from building the model, which no
    longer connect to anything, aren't in what the page is sent."""
    from app.services.sandbox_worker import serialize_composition

    em = next(n for n in serialize_composition("EGO_comp", ego, {}, {}, {})["nodes"]
              if n["name"] == "EM")
    ends = [(p["sender"]["port"], p["receiver"]["port"]) for p in em["cim"]["projections"]]
    assert len(ends) == len(set(ends)), ends


def test_a_small_nested_model_is_described_the_same_each_time(tmp_path):
    from app.services.sandbox_worker import serialize_composition

    path = tmp_path / "nested.py"
    path.write_text(NESTED)
    outer = _load(path).outer
    # Nothing analysed this model's graph while it was built, so the first
    # description does, and makes its interface ports; after that, nothing.
    first = serialize_composition("outer", outer, {}, {}, {})
    analysed = _counts(outer)
    second = serialize_composition("outer", outer, {}, {}, {})
    assert _text(second) == _text(first)
    assert _counts(outer) == analysed
