"""Renaming a node and setting its size from the Inspector (#699).

A node put down from the Components panel has the same variable and name
(``New_TransferMechanism_1``). Renaming it in the Inspector renames both,
everywhere the code uses the variable, and the saved layout follows. Its size
is written as ``input_shapes=``, and kept only when PsyNeuLink builds it.
"""

import json
import tempfile
from pathlib import Path

import pytest

from app.services.file_writer import (
    apply_node_rename,
    apply_structural_change,
    check_variable_name,
    rename_variable,
    set_input_shapes,
)

PLACED = """import psyneulink as pnl

input_node = pnl.TransferMechanism(input_shapes=[2], name='input_node')

New_TransferMechanism_1 = pnl.TransferMechanism(
    name='New_TransferMechanism_1'
)

to_new = pnl.MappingProjection(sender=input_node, receiver=New_TransferMechanism_1, name='to_new')

comp = pnl.Composition(name='comp')
comp.add_node(input_node)
comp.add_node(New_TransferMechanism_1)
comp.add_projection(to_new)
comp.scheduler.add_condition(New_TransferMechanism_1, pnl.EveryNCalls(input_node, 1))
inputs = {input_node: [[1, 2]]}
# New_TransferMechanism_1 in a comment stays as written
print(New_TransferMechanism_1.name, comp.nodes, f"{New_TransferMechanism_1}")
"""


@pytest.fixture
def placed(tmp_path):
    f = tmp_path / "placed.py"
    f.write_text(PLACED)
    return f


def test_the_variable_and_name_are_renamed_everywhere_in_one_write(placed):
    out = apply_node_rename(str(placed), "New_TransferMechanism_1", "colors_input", ["input_node"],
                            "New_TransferMechanism_1", rename_variable_too=True)
    assert "colors_input = pnl.TransferMechanism(" in out
    assert "name='colors_input'" in out
    assert "receiver=colors_input" in out
    assert "comp.add_node(colors_input)" in out
    assert "add_condition(colors_input," in out
    assert "print(colors_input.name" in out
    # A comment and other names spelled alike are left as they were.
    assert "# New_TransferMechanism_1 in a comment" in out
    assert out.count("New_TransferMechanism_1") == 1
    assert placed.read_text() == out
    compile(out, "placed.py", "exec")


def test_only_the_name_changes_when_not_asked_to_rename_the_variable(placed):
    out = apply_node_rename(str(placed), "New_TransferMechanism_1", "Colors Input", [], "New_TransferMechanism_1")
    assert "New_TransferMechanism_1 = pnl.TransferMechanism(" in out
    assert "name='Colors Input'" in out


@pytest.mark.parametrize("bad, why", [
    ("colors input", "isn't a Python name"),
    ("3colors", "isn't a Python name"),
    ("class", "keyword"),
    ("input_node", "already used"),
    ("pnl", "already used"),
    ("comp", "already used"),
])
def test_a_variable_name_that_would_break_the_code_is_refused(placed, bad, why):
    assert why in (check_variable_name(PLACED, "New_TransferMechanism_1", bad) or "")
    with pytest.raises(ValueError, match=why):
        apply_node_rename(str(placed), "New_TransferMechanism_1", bad, [], "New_TransferMechanism_1",
                          rename_variable_too=True)
    assert placed.read_text() == PLACED


def test_keyword_arguments_and_attributes_spelled_like_the_variable_are_kept():
    src = "a = 1\nb = f(a=a, c=x.a)\n"
    assert rename_variable(src, "a", "z") == "z = 1\nb = f(a=z, c=x.a)\n"


def test_the_route_carries_the_saved_position_to_the_new_variable(placed):
    from fastapi.testclient import TestClient
    from app.main import app

    layout = placed.with_suffix(".pnlview.json")
    layout.write_text(json.dumps({"version": 1, "positions": {"New_TransferMechanism_1": {"x": 10, "y": 20}}}))
    resp = TestClient(app).post("/api/model/rename-node", json={
        "file_path": str(placed), "var_name": "New_TransferMechanism_1", "new_name": "colors_input",
        "existing_names": ["input_node"], "current_name": "New_TransferMechanism_1", "rename_variable": True,
    })
    assert resp.status_code == 200, resp.text
    assert "colors_input = pnl.TransferMechanism(" in resp.json()["source"]
    positions = json.loads(layout.read_text())["positions"]
    assert positions == {"colors_input": {"x": 10, "y": 20}}


# --- size: input_shapes= ------------------------------------------------------

@pytest.mark.parametrize("given, written", [("3", "[3]"), ("[3]", "[3]"), ("3, 2", "[3, 2]"), ("[3,2]", "[3, 2]"), ("(4,)", "[4]")])
def test_a_size_is_written_as_input_shapes(given, written):
    out = set_input_shapes(PLACED, {"var_name": "New_TransferMechanism_1", "value": given})
    assert f"input_shapes={written}" in out
    compile(out, "x.py", "exec")


def test_a_new_size_goes_before_the_name():
    out = set_input_shapes(PLACED, {"var_name": "New_TransferMechanism_1", "value": "3"})
    assert "New_TransferMechanism_1 = pnl.TransferMechanism(\n    input_shapes=[3],\n    name='New_TransferMechanism_1'\n)" in out
    one_line = "import psyneulink as pnl\nm = pnl.TransferMechanism(function=pnl.Linear(), name='m')\n"
    assert "m = pnl.TransferMechanism(function=pnl.Linear(), input_shapes=[2], name='m')" in set_input_shapes(one_line, {"var_name": "m", "value": "2"})


def test_a_size_already_written_is_replaced():
    out = set_input_shapes(PLACED, {"var_name": "input_node", "value": "5"})
    assert "input_node = pnl.TransferMechanism(input_shapes=[5], name='input_node')" in out


def test_the_older_spelling_size_is_replaced_not_doubled():
    src = "import psyneulink as pnl\nm = pnl.TransferMechanism(size=2, name='m')\n"
    out = set_input_shapes(src, {"var_name": "m", "value": "4"})
    assert "input_shapes=[4]" in out
    assert "size=" not in out.replace("input_shapes", "")


@pytest.mark.parametrize("bad", ["0", "-1", "three", "[]", "[2, 'a']", "1.5", "True"])
def test_a_size_that_isnt_one_is_refused(bad):
    with pytest.raises(ValueError, match="isn't a size"):
        set_input_shapes(PLACED, {"var_name": "New_TransferMechanism_1", "value": bad})


def test_the_route_writes_a_size_that_builds():
    from fastapi.testclient import TestClient
    from app.main import app

    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "m.py"
        f.write_text(PLACED)
        resp = TestClient(app).post("/api/model/structural-change", json={
            "file_path": str(f),
            "changes": {"action": "set_input_shapes", "var_name": "New_TransferMechanism_1", "value": "3"},
        })
        assert resp.status_code == 200, resp.text
        assert "input_shapes=[3]" in f.read_text()


def test_the_route_restores_the_file_when_the_size_does_not_build():
    """input_node's projection is 2 wide; a size the projection can't feed
    doesn't build, so the file goes back and the reason comes back."""
    from fastapi.testclient import TestClient
    from app.main import app

    src = PLACED.replace(
        "to_new = pnl.MappingProjection(sender=input_node, receiver=New_TransferMechanism_1, name='to_new')",
        "to_new = pnl.MappingProjection(sender=input_node, receiver=New_TransferMechanism_1, "
        "matrix=[[1, 0], [0, 1]], name='to_new')",
    )
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "m.py"
        f.write_text(src)
        resp = TestClient(app).post("/api/model/structural-change", json={
            "file_path": str(f),
            "changes": {"action": "set_input_shapes", "var_name": "New_TransferMechanism_1", "value": "3"},
        })
        assert resp.status_code == 400, resp.text
        assert "couldn't build" in resp.json()["detail"]
        assert f.read_text() == src
