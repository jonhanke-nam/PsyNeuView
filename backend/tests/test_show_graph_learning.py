"""With learning shown, a projection that learns is show_graph's diamond (#469).

show_graph, asked with ``show_learning``, draws each projection that receives
a learning projection as a node of its own (``learning_projection_shape``, a
diamond) between its sender and receiver: a line with no arrowhead from the
sender to the diamond, an arrow from the diamond to the receiver, and the
learning projection from its learning mechanism to the diamond. Each load of
a model that learns now sends that picture's shapes, edges and diamonds
(``showGraphLearning``), read from show_graph's own description, so the
canvas draws the same.
"""

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import show_graph_cache
from app.services.sandbox_worker import show_graph_learned_projections

client = TestClient(app, raise_server_exceptions=False)

BACKEND = Path(__file__).resolve().parent.parent


@pytest.fixture(autouse=True)
def empty_cache():
    show_graph_cache.clear()
    yield
    show_graph_cache.clear()


def load(tmp_path, rel, **extra):
    path = tmp_path / Path(rel).name
    shutil.copy(BACKEND / rel, path)
    resp = client.post("/api/model/load", json={"file_path": str(path), **extra})
    assert resp.status_code == 200, resp.text
    return resp.json()["model"]


def test_reads_each_diamond_and_its_three_connections_from_the_description():
    dot = "\n".join([
        'digraph "XOR Composition" {',
        "\tnode [color=black fontname=arial fontsize=12 penwidth=1 shape=record]",
        '\tInput [color=green penwidth=3 rank=source shape=oval]',
        '\t"Input Weights" [color=black penwidth=1 shape=diamond]',
        '\tInput -> "Input Weights" [arrowhead=none color=black penwidth=1]',
        '\t"Input Weights" -> Hidden [color=black penwidth=1]',
        '\t"Learning Mechanism for Input Weights" -> "Input Weights" [label="" color=orange penwidth=1]',
        '\tHidden -> Output [label="" arrowhead=normal color=black penwidth=1]',
        '\t"Learning Mechanism for Input Weights" [color=orange penwidth=1 rank=min shape=oval]',
        '\tInput -> Hidden [arrowhead=none constraint=true style=invis weight=100]',
        "}",
    ])
    assert show_graph_learned_projections(dot) == [{
        "name": "Input Weights",
        "shape": "diamond",
        "color": "black",
        "penwidth": "1",
        "sender": "Input",
        "receiver": "Hidden",
        "learning": ["Learning Mechanism for Input Weights"],
    }]


def test_no_diamonds_without_learning_shown():
    dot = "\n".join([
        'digraph c {',
        '\tInput [color=green penwidth=3 rank=source shape=oval]',
        '\tInput -> Hidden [label="" arrowhead=normal color=black penwidth=1]',
        "}",
    ])
    assert show_graph_learned_projections(dot) == []
    assert show_graph_learned_projections("") == []
    assert show_graph_learned_projections(None) == []


# Each model's projections that learn: (sender, receiver) by name.
LEARNED = {
    "demos/xor_learning.py": {
        "Input Weights": ("Input", "Hidden"),
        "Output Weights": ("Hidden", "Output"),
    },
    "reference_models/MontagueDayanSejnowski96.py": {
        "MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]": ("SAMPLE", "Action Selection"),
    },
}


@pytest.mark.parametrize("rel", sorted(LEARNED))
def test_a_model_that_learns_comes_with_show_graphs_diamonds(tmp_path, rel):
    model = load(tmp_path, rel)
    look = model.get("showGraphLearning")
    assert look, "the load sends show_graph's picture with learning shown"
    got = {p["name"]: (p["sender"], p["receiver"]) for p in look["projections"]}
    assert got == LEARNED[rel]
    for p in look["projections"]:
        assert p["shape"] == "diamond"
        assert look["shapes"][p["name"]] == "diamond"
        # Its learning mechanism, a node the canvas draws with learning shown.
        assert p["learning"] and all(n.startswith("Learning Mechanism") for n in p["learning"])
        # The three edges show_graph draws for it.
        ends = {(e["sender"], e["receiver"]): e for e in look["edges"]}
        assert ends[(p["sender"], p["name"])]["arrowhead"] == "none"
        assert (p["name"], p["receiver"]) in ends
        assert ends[(p["learning"][0], p["name"])]["color"] == "orange"
    # The plain picture is still the plain one: no diamonds in it.
    assert "diamond" not in model.get("showGraphShapes", {}).values()


def test_a_model_that_doesnt_learn_isnt_asked_with_learning_shown(tmp_path):
    model = load(tmp_path, "reference_models/stroop_reference_basic.py")
    assert "showGraphLearning" not in model


@pytest.mark.parametrize("rel", sorted(LEARNED))
def test_each_learning_projection_comes_with_the_model_ending_on_its_projection(tmp_path, rel):
    """A learning projection ends on the matrix of the projection it changes,
    not on a node, so the composition doesn't list it; the load does, so the
    canvas can draw it to that projection's diamond."""
    model = load(tmp_path, rel)
    ends = {
        (p["sender"]["mechanism"], p["receiver"]["mechanism"])
        for c in model["compositions"]
        for p in (c.get("learning") or {}).get("projections", [])
        if p["type"] == "LearningProjection"
    }
    want = {(f"Learning Mechanism for {name}", name) for name in LEARNED[rel]}
    assert ends == want
