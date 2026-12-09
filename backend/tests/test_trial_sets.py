"""Trial sets written into the code, and read from and written to files (#673).

A set is a module-level dict in PsyNeuLink's own shape (#1216). Saving one,
renaming, duplicating and deleting it are each one write through
``/api/model/structural-change`` (so one Undo), and the model must still
build afterwards, or the file is put back. Trials are also read from a CSV,
YAML or JSON file, with each bad cell named by its row and column.
"""

import textwrap

from fastapi.testclient import TestClient

from app.main import app
from app.services import trial_sets

client = TestClient(app)

MODEL = textwrap.dedent("""
    import psyneulink as pnl

    a = pnl.TransferMechanism(name='a', input_shapes=1)
    b = pnl.ProcessingMechanism(
        name='b',
        input_ports=[{pnl.NAME: 'B', pnl.VARIABLE: [0, 0]}],
        params={pnl.INPUT_LABELS_DICT: {'left': [1, 0], 'right': [0, 1]}},
    )
    out = pnl.TransferMechanism(name='out', input_shapes=2)
    comp = pnl.Composition(name='comp', pathways=[[a], [b, out]])

    if __name__ == "__main__":
        comp.run(inputs={a: [1], b: [[1, 0]]})
""").lstrip()

NODES = [
    {"varName": "a", "name": "a", "role": "input", "ports": [{"name": "InputPort-0", "size": 1}]},
    {"varName": "b", "name": "b", "role": "input",
     "ports": [{"name": "B", "size": 2, "labels": {"left": [1, 0], "right": [0, 1]}}]},
]


def _model(tmp_path, source=MODEL):
    path = tmp_path / "model.py"
    path.write_text(source)
    return path


def _change(path, **changes):
    return client.post("/api/model/structural-change", json={"file_path": str(path), "changes": changes})


def _sets(resp):
    return {s["name"]: s for s in resp.json()["model"].get("inputSets", [])}


def test_saving_typed_trials_writes_a_run_set_the_tab_then_offers(tmp_path):
    path = _model(tmp_path)
    resp = _change(path, action="add_trial_set", name="my_trials", kind="run", composition="comp",
                   inputs={"a": [[1], [0.5]], "b": ["left", [0, 1]]}, node_names={"a": "a", "b": "b"})
    assert resp.status_code == 200, resp.text
    source = path.read_text()
    # Written as PsyNeuLink takes it, labels as labels, after the composition
    # is built and before the __main__ block.
    assert 'my_trials = {\n    a: [[1], [0.5]],\n    b: ["left", [0, 1]],\n}' in source
    assert source.index("my_trials = {") > source.index("comp = pnl.Composition")
    assert source.index("my_trials = {") < source.index('if __name__ == "__main__":')
    found = _sets(resp)["my_trials"]
    assert found["kind"] == "run"
    assert found["inputs"] == {"a": [[1.0], [0.5]], "b": ["left", [0.0, 1.0]]}


def test_a_learn_set_is_written_with_inputs_targets_and_epochs(tmp_path):
    path = _model(tmp_path)
    resp = _change(path, action="add_trial_set", name="training", kind="learn", composition="comp",
                   inputs={"b": [[1, 0], [0, 1]]}, targets={"out": [[0, 1], [1, 0]]}, epochs=5)
    assert resp.status_code == 200, resp.text
    assert ('training = {\n    "inputs": {\n        b: [[1, 0], [0, 1]],\n    },\n'
            '    "targets": {\n        out: [[0, 1], [1, 0]],\n    },\n    "epochs": 5,\n}') in path.read_text()


def test_a_large_set_is_written_compactly(tmp_path):
    path = _model(tmp_path)
    trials = [[i % 2] for i in range(400)]
    resp = _change(path, action="add_trial_set", name="many", kind="run", composition="comp",
                   inputs={"a": trials, "b": [[1, 0]] * 400})
    assert resp.status_code == 200, resp.text
    block = path.read_text().split("many = {")[1].split("\n}")[0]
    lines = block.strip("\n").splitlines()
    assert len(lines) < 100  # one trial per line would be 800
    assert all(len(line) <= trial_sets.LINE_WIDTH for line in lines)


def test_a_node_with_no_variable_is_named_through_the_composition(tmp_path):
    source = MODEL.replace("comp = pnl.Composition(name='comp', pathways=[[a], [b, out]])",
                           "comp = pnl.Composition(name='comp', pathways=[[a], [b, out], "
                           "[pnl.TransferMechanism(name='c')]])")
    path = _model(tmp_path, source)
    resp = _change(path, action="add_trial_set", name="with_c", kind="run", composition="comp",
                   inputs={"a": [[1]], "b": [[1, 0]], "c": [[2]]}, node_names={"c": "c"})
    assert resp.status_code == 200, resp.text
    assert 'comp.nodes["c"]: [[2]],' in path.read_text()
    assert "with_c" in _sets(resp)


def test_a_bad_name_is_refused_and_nothing_is_written(tmp_path):
    path = _model(tmp_path)
    for name, why in [("2nd", "Python name"), ("class", "Python word"), ("_hidden", "hidden"),
                      ("comp", "already uses")]:
        resp = _change(path, action="add_trial_set", name=name, kind="run", composition="comp",
                       inputs={"a": [[1]], "b": [[1, 0]]})
        assert resp.status_code == 400
        assert why in resp.json()["detail"]
    assert path.read_text() == MODEL


def test_a_set_that_breaks_the_build_is_refused_and_the_file_put_back(tmp_path):
    path = _model(tmp_path)
    # `ghost` parses but isn't defined: the model no longer builds.
    resp = _change(path, action="add_trial_set", name="broken", kind="run", composition="comp",
                   inputs={"ghost": [[1]]})
    assert resp.status_code == 400
    assert "left as it was" in resp.json()["detail"]
    assert path.read_text() == MODEL


def test_rename_changes_the_set_and_every_use_of_it(tmp_path):
    source = MODEL.replace('if __name__ == "__main__":',
                           'pulse = {a: [1, 0], b: [[1, 0], [0, 1]]}\n\nif __name__ == "__main__":')
    source = source.replace("comp.run(inputs={a: [1], b: [[1, 0]]})", "comp.run(inputs=pulse)")
    path = _model(tmp_path, source)
    resp = _change(path, action="rename_trial_set", name="pulse", new_name="two_trials")
    assert resp.status_code == 200, resp.text
    text = path.read_text()
    assert "two_trials = {a: [1, 0]" in text
    assert "comp.run(inputs=two_trials)" in text
    assert "pulse" not in text
    assert "two_trials" in _sets(resp)


def test_duplicate_copies_the_set_under_a_new_name_just_after_it(tmp_path):
    source = MODEL.replace('if __name__ == "__main__":',
                           'pulse = {a: [1, 0], b: [[1, 0], [0, 1]]}\n\nif __name__ == "__main__":')
    path = _model(tmp_path, source)
    resp = _change(path, action="duplicate_trial_set", name="pulse", new_name="pulse_copy")
    assert resp.status_code == 200, resp.text
    text = path.read_text()
    assert "pulse = {a: [1, 0], b: [[1, 0], [0, 1]]}\n\npulse_copy = {a: [1, 0], b: [[1, 0], [0, 1]]}" in text
    assert list(_sets(resp)) == ["pulse", "pulse_copy"]


def test_delete_removes_the_set_unless_the_code_uses_it(tmp_path):
    source = MODEL.replace('if __name__ == "__main__":',
                           'pulse = {a: [1, 0], b: [[1, 0], [0, 1]]}\nkept = {a: [1], b: [[0, 1]]}\n\n'
                           'if __name__ == "__main__":')
    source = source.replace("comp.run(inputs={a: [1], b: [[1, 0]]})", "comp.run(inputs=kept)")
    path = _model(tmp_path, source)
    resp = _change(path, action="delete_trial_set", name="pulse")
    assert resp.status_code == 200, resp.text
    assert "pulse" not in path.read_text()
    assert list(_sets(resp)) == ["kept"]
    used = _change(path, action="delete_trial_set", name="kept")
    assert used.status_code == 400
    assert "uses “kept” on line" in used.json()["detail"]
    assert "kept = {" in path.read_text()


# --- Reading trials from a file ---


def _parse(text, filename="trials.csv", nodes=NODES, kind="run"):
    resp = client.post("/api/trial-sets/parse",
                       json={"text": text, "filename": filename, "nodes": nodes, "kind": kind})
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_csv_with_labels_and_vectors_in_one_column(tmp_path):
    got = _parse("a,b\n1,left\n0.5,\"[0, 1]\"\n")
    assert got["errors"] == []
    assert got["trials"] == 2
    assert got["inputs"] == {"a": [[1], [0.5]], "b": ["left", [0, 1]]}


def test_csv_with_a_vector_spread_across_columns_and_a_port_name():
    got = _parse("a[0],b[0],b[1]\n1,1,0\n0,0,1\n")
    assert got["errors"] == []
    assert got["inputs"]["b"] == [[1, 0], [0, 1]]
    got = _parse("a,b[B]\n1,right\n")
    assert got["errors"] == []
    assert got["inputs"]["b"] == ["right"]


def test_a_bad_cell_is_refused_with_its_row_and_column():
    got = _parse("a,b\n1,left\n2,blue\n3,\"[1, 0, 0]\"\n")
    assert [(e["row"], e["column"]) for e in got["errors"]] == [(2, "b"), (3, "b")]
    assert "“blue” isn't a number" in got["errors"][0]["message"]
    assert "left, right" in got["errors"][0]["message"]
    assert "this port takes 2" in got["errors"][1]["message"]


def test_a_missing_or_unknown_column_is_named():
    got = _parse("a,colour\n1,2\n")
    messages = " ".join(e["message"] for e in got["errors"])
    assert "“colour” isn't one of the nodes" in messages
    assert "No column for b" in messages


def test_yaml_and_json_in_psyneulink_shapes():
    got = _parse("a: [1, 0]\nb: [left, [0, 1]]\n", "set.yaml")
    assert got["errors"] == []
    assert got["inputs"] == {"a": [[1], [0]], "b": ["left", [0, 1]]}
    learn_nodes = NODES[1:] + [{"varName": "out", "name": "out", "role": "target", "ports": [{"size": 2}]}]
    got = _parse('{"inputs": {"b": [[1, 0]]}, "targets": {"out": [[0, 1]]}, "epochs": 3}',
                 "set.json", learn_nodes, "learn")
    assert got["errors"] == []
    assert got["inputs"] == {"b": [[1, 0]]}
    assert got["targets"] == {"out": [[0, 1]]}
    assert got["epochs"] == 3


def test_learn_takes_a_label_as_its_numbers():
    got = _parse("b\nright\n", kind="learn", nodes=NODES[1:])
    assert got["errors"] == []
    assert got["inputs"] == {"b": [[0, 1]]}


def test_a_file_read_by_path_must_be_a_trials_file(tmp_path):
    good = tmp_path / "trials.csv"
    good.write_text("a,b\n1,left\n")
    resp = client.post("/api/trial-sets/parse", json={"path": str(good), "nodes": NODES})
    assert resp.status_code == 200
    assert resp.json()["inputs"]["b"] == ["left"]
    resp = client.post("/api/trial-sets/parse", json={"path": str(_model(tmp_path)), "nodes": NODES})
    assert resp.status_code == 400


def test_export_reads_back_the_same_trials():
    inputs = {"a": [[1], [0.5]], "b": ["left", [0, 1]]}
    for fmt, name in [("csv", "x.csv"), ("yaml", "x.yaml"), ("json", "x.json")]:
        resp = client.post("/api/trial-sets/export",
                           json={"format": fmt, "kind": "run", "name": "x", "nodes": NODES, "inputs": inputs})
        assert resp.status_code == 200, resp.text
        back = _parse(resp.json()["text"], name)
        assert back["errors"] == [], (fmt, back["errors"])
        assert back["inputs"] == inputs, fmt


def test_an_imported_csv_saved_as_a_set_builds(tmp_path):
    path = _model(tmp_path)
    got = _parse("a,b[0],b[1]\n1,1,0\n0,0,1\n")
    resp = _change(path, action="add_trial_set", name="from_csv", kind="run", composition="comp",
                   inputs=got["inputs"])
    assert resp.status_code == 200, resp.text
    assert _sets(resp)["from_csv"]["inputs"] == {"a": [[1.0], [0.0]], "b": [[1.0, 0.0], [0.0, 1.0]]}


def test_a_set_for_a_node_with_several_ports_is_offered(tmp_path):
    source = MODEL.replace(
        "a = pnl.TransferMechanism(name='a', input_shapes=1)",
        "a = pnl.TransferMechanism(name='a', input_ports=[{pnl.NAME: 'P', pnl.VARIABLE: [0, 0]}, "
        "{pnl.NAME: 'Q', pnl.VARIABLE: [0]}])",
    )
    path = _model(tmp_path, source)
    resp = _change(path, action="add_trial_set", name="two_ports", kind="run", composition="comp",
                   inputs={"a": [[[1, 0], [0.5]], [[0, 1], [1]]], "b": ["left", "right"]})
    assert resp.status_code == 200, resp.text
    assert "a: [[[1, 0], [0.5]], [[0, 1], [1]]]," in path.read_text()
    assert _sets(resp)["two_ports"]["inputs"]["a"] == [[[1.0, 0.0], [0.5]], [[0.0, 1.0], [1.0]]]


def test_a_new_set_goes_after_the_sets_already_there(tmp_path):
    source = MODEL.replace('if __name__ == "__main__":',
                           'comp.show_graph\n\npulse = {a: [1], b: [[1, 0]]}\n\nif __name__ == "__main__":')
    path = _model(tmp_path, source)
    resp = _change(path, action="add_trial_set", name="later", kind="run", composition="comp",
                   inputs={"a": [[0]], "b": [[0, 1]]}, existing_sets=["pulse"])
    assert resp.status_code == 200, resp.text
    assert list(_sets(resp)) == ["pulse", "later"]
