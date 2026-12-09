"""Add learning to a pathway, and remove it, from the graph (#657).

"Add learning to this pathway…" writes PsyNeuLink's own call
(``add_backpropagation_learning_pathway``, ``add_td_learning_pathway``, …) as
a structural change; PsyNeuLink then builds the learning mechanisms, the
comparator and the TARGET input. These start from the bundled demos with
their learning taken out, write it back through the same route the page
uses, and check that the model still builds and that it learns.
"""

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.executor import learn_model
from app.services.file_writer import apply_structural_change
from app.services.introspector import load_and_introspect
from app.services.learning_pathway_writer import add_learning_pathway, list_learning, remove_learning_pathway

client = TestClient(app)
DEMOS = Path(__file__).parent.parent / "demos"

XOR_LEARNING = (
    "learning_components = xor_comp.add_backpropagation_learning_pathway(\n"
    "    pathway=[input, input_weights, hidden, output_weights, output])"
)
XOR_PLAIN = "xor_comp.add_linear_processing_pathway(pathway=[input, input_weights, hidden, output_weights, output])"
TD_LEARNING = (
    "td_learning.add_td_learning_pathway(\n"
    "    [cue, cue_to_value, value_estimate],\n"
    "    learning_rate=0.2,\n"
    "    name='td_pathway',\n"
    ")"
)
TD_PLAIN = "td_learning.add_linear_processing_pathway([cue, cue_to_value, value_estimate])"

X = [[0, 0], [0, 1], [1, 0], [1, 1]]
Y = [[0], [1], [1], [0]]
CUE = [1.0] * 10
REWARD = [1.0 if t == 7 else 0.0 for t in range(10)]


def _copy(tmp_path, demo, old, new):
    path = tmp_path / demo
    text = (DEMOS / demo).read_text()
    assert old in text, f"{demo} no longer has the call this test removes"
    path.write_text(text.replace(old, new))
    return path


@pytest.fixture
def xor_plain(tmp_path):
    return _copy(tmp_path, "xor_learning.py", XOR_LEARNING, XOR_PLAIN)


@pytest.fixture
def td_plain(tmp_path):
    return _copy(tmp_path, "td_learning.py", TD_LEARNING, TD_PLAIN)


def _profile(path, comp):
    model = load_and_introspect(str(path))
    assert not model.get("error"), model.get("error")
    c = next(c for c in model["compositions"] if c.get("varName") == comp)
    return c.get("learningProfile") or {}


def test_without_its_call_xor_has_nothing_to_learn(xor_plain):
    assert _profile(xor_plain, "xor_comp")["kind"] == "none"


def test_backpropagation_on_xor_builds_and_the_error_falls(xor_plain):
    source = apply_structural_change(str(xor_plain), {
        "action": "add_learning_pathway",
        "composition": "xor_comp",
        "learning_type": "backpropagation",
        "pathway": ["input", "hidden", "output"],
        "learning_rate": 3,
    })
    # The weights the code declares are named, so those are the ones trained.
    line = (
        "xor_comp.add_backpropagation_learning_pathway("
        "pathway=[input, input_weights, hidden, output_weights, output], learning_rate=3)"
    )
    assert line in source
    # After the statement that adds the nodes, before the training set.
    assert source.index(XOR_PLAIN) < source.index(line) < source.index("xor_training = {")
    profile = _profile(xor_plain, "xor_comp")
    assert profile["kind"] == "pathway"
    assert profile["targetNodes"] == ["Output"]
    assert "TARGET for Output" in profile["generatedNodes"]

    result = learn_model(str(xor_plain), "xor_comp", {"input": X}, {"output": Y}, epochs=300, use_sandbox=False)
    assert "error" not in result, result
    losses = result["epochLosses"]
    assert losses[-1] < losses[0] / 10


def test_removing_it_puts_the_code_back(xor_plain):
    before = xor_plain.read_text()
    apply_structural_change(str(xor_plain), {
        "action": "add_learning_pathway", "composition": "xor_comp",
        "learning_type": "backpropagation", "pathway": ["input", "hidden", "output"],
    })
    calls = list_learning(xor_plain.read_text())["calls"]
    assert [c["kind"] for c in calls] == ["backpropagation"]
    assert calls[0]["names"] == ["input", "input_weights", "hidden", "output_weights", "output"]
    apply_structural_change(str(xor_plain), {"action": "remove_learning_pathway", "lines": [calls[0]["line"]]})
    assert xor_plain.read_text() == before
    assert _profile(xor_plain, "xor_comp")["kind"] == "none"


def test_removing_the_only_call_that_adds_the_nodes_keeps_them(tmp_path):
    # The XOR demo as shipped: its learning call is what adds the nodes.
    path = tmp_path / "xor_learning.py"
    shutil.copy(DEMOS / "xor_learning.py", path)
    call = list_learning(path.read_text())["calls"][0]
    source = apply_structural_change(str(path), {"action": "remove_learning_pathway", "lines": [call["line"]]})
    assert list_learning(source)["calls"] == []
    assert (
        "learning_components = xor_comp.add_linear_processing_pathway("
        "pathway=[input, input_weights, hidden, output_weights, output])"
    ) in source
    model = load_and_introspect(str(path))
    names = {n["name"] for n in model["compositions"][0]["nodes"]}
    assert {"Input", "Hidden", "Output"} <= names
    assert "Comparator" not in names


def test_td_learning_builds_and_the_prediction_error_falls(td_plain):
    source = apply_structural_change(str(td_plain), {
        "action": "add_learning_pathway", "composition": "td_learning",
        "learning_type": "td", "pathway": ["cue", "value_estimate"], "learning_rate": 0.2,
    })
    # The projection the code declares is named, so PsyNeuLink trains it.
    assert "td_learning.add_td_learning_pathway(pathway=[cue, cue_to_value, value_estimate], learning_rate=0.2)" in source
    profile = _profile(td_plain, "td_learning")
    assert profile["metric"]["id"] == "prediction_error"
    result = learn_model(
        str(td_plain), "td_learning", {"cue": [CUE] * 5}, {"value_estimate": [REWARD] * 5},
        epochs=20, use_sandbox=False,
    )
    assert "error" not in result, result
    assert result["epochLosses"][-1] < result["epochLosses"][0] / 100


RL_MODEL = (
    "import psyneulink as pnl\n\n"
    "stim = pnl.TransferMechanism(name='stim', input_shapes=2)\n"
    "action = pnl.TransferMechanism(name='action', input_shapes=2, function=pnl.SoftMax(output=pnl.PROB))\n"
    "stim_to_action = pnl.MappingProjection(sender=stim, receiver=action)\n\n"
    "rl = pnl.Composition(name='rl')\n"
    "rl.add_node(stim)\n"
    "rl.add_node(action)\n"
    "rl.add_projection(stim_to_action)\n"
)


def test_reinforcement_builds_on_a_softmax_output(tmp_path):
    # Connected the way drag-to-connect writes it: a declared projection.
    path = tmp_path / "rl.py"
    path.write_text(RL_MODEL)
    apply_structural_change(str(path), {
        "action": "add_learning_pathway", "composition": "rl",
        "learning_type": "reinforcement", "pathway": ["stim", "action"], "learning_rate": 0.1,
    })
    assert "rl.add_reinforcement_learning_pathway(pathway=[stim, stim_to_action, action]" in path.read_text()
    profile = _profile(path, "rl")
    assert profile["kind"] == "pathway" and profile["targetNodes"] == ["action"]
    result = learn_model(str(path), "rl", {"stim": [[1, 0]] * 3}, {"action": [[1]] * 3}, epochs=3, use_sandbox=False)
    assert "error" not in result, result


def test_hebbian_turns_on_enable_learning(tmp_path):
    path = tmp_path / "hebbian_learning.py"
    path.write_text((DEMOS / "hebbian_learning.py").read_text().replace("    enable_learning=True,\n", ""))
    assert _profile(path, "hebbian_learning")["kind"] == "none"
    source = apply_structural_change(str(path), {
        "action": "add_learning_pathway", "composition": "hebbian_learning",
        "learning_type": "hebbian", "pathway": ["feature_layer"],
    })
    assert "enable_learning=True" in source
    profile = _profile(path, "hebbian_learning")
    assert profile["metric"]["id"] == "weight_change"
    assert list_learning(source)["enabledNodes"][0]["varName"] == "feature_layer"
    source = apply_structural_change(str(path), {"action": "remove_learning_pathway", "nodes": ["feature_layer"]})
    assert list_learning(source)["enabledNodes"] == []
    assert _profile(path, "hebbian_learning")["kind"] == "none"


@pytest.mark.parametrize("changes, message", [
    ({"learning_type": "td", "pathway": ["input", "hidden", "output"]}, "exactly 2 nodes"),
    ({"learning_type": "reinforcement", "pathway": ["input"]}, "exactly 2 nodes"),
    ({"learning_type": "backpropagation", "pathway": ["input"]}, "at least 2 nodes"),
    ({"learning_type": "backpropagation", "pathway": ["input", "nowhere"]}, "nowhere"),
    ({"learning_type": "backpropagation", "pathway": ["input", "hidden"], "learning_rate": "fast"}, "must be a number"),
    ({"learning_type": "backpropagation", "pathway": ["input", "hidden"], "learning_rate": -1}, "positive"),
    ({"learning_type": "backpropagation", "pathway": ["input", "os.system('x')"]}, "not a valid node name"),
    ({"learning_type": "sideways", "pathway": ["input", "hidden"]}, "Unknown learning type"),
])
def test_refused_with_a_reason(xor_plain, changes, message):
    with pytest.raises(ValueError, match=message):
        add_learning_pathway(xor_plain.read_text(), {"composition": "xor_comp", **changes})


def test_a_pathway_that_already_learns_is_refused(tmp_path):
    source = (DEMOS / "xor_learning.py").read_text()
    with pytest.raises(ValueError, match="already learns"):
        add_learning_pathway(source, {
            "composition": "xor_comp", "learning_type": "backpropagation",
            "pathway": ["input", "hidden", "output"],
        })


def test_an_autodiff_composition_has_learning_built_in():
    source = (DEMOS / "autodiff_feedforward.py").read_text()
    comp = next(l.split("=")[0].strip() for l in source.splitlines() if "AutodiffComposition(" in l)
    with pytest.raises(ValueError, match="built in"):
        add_learning_pathway(source, {
            "composition": comp, "learning_type": "backpropagation", "pathway": ["a", "b"],
        })


def test_the_route_writes_it_and_lists_it(xor_plain):
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(xor_plain),
        "changes": {
            "action": "add_learning_pathway", "composition": "xor_comp",
            "learning_type": "backpropagation", "pathway": ["input", "hidden", "output"],
        },
    })
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert not body["model"].get("error")
    listed = client.post("/api/model/learning-calls", json={"source": body["source"]}).json()
    assert [c["method"] for c in listed["calls"]] == ["add_backpropagation_learning_pathway"]

    bad = client.post("/api/model/structural-change", json={
        "file_path": str(xor_plain),
        "changes": {"action": "add_learning_pathway", "composition": "xor_comp",
                    "learning_type": "td", "pathway": ["input", "hidden", "output"]},
    })
    assert bad.status_code == 400 and "exactly 2" in bad.json()["detail"]


def test_listing_unparseable_code_lists_nothing():
    assert list_learning("x = (") == {"calls": [], "enabledNodes": []}
    with pytest.raises(ValueError, match="doesn't parse"):
        remove_learning_pathway("x = (", {"lines": [1]})



def test_a_change_psyneulink_cannot_build_is_not_made(tmp_path):
    # TD over a projection the code doesn't name: PsyNeuLink refuses to make a
    # second one, so the route puts the file back and says why.
    path = tmp_path / "rl.py"
    path.write_text(RL_MODEL.replace(
        "stim_to_action = pnl.MappingProjection(sender=stim, receiver=action)\n", ""
    ).replace("rl.add_projection(stim_to_action)\n", "rl.add_linear_processing_pathway([stim, action])\n"))
    before = path.read_text()
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(path),
        "changes": {"action": "add_learning_pathway", "composition": "rl",
                    "learning_type": "td", "pathway": ["stim", "action"]},
    })
    assert resp.status_code == 400
    assert "wasn't made" in resp.json()["detail"] and "Give it a variable" in resp.json()["detail"]
    assert path.read_text() == before
