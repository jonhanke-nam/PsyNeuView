"""The labels example model loads and runs with label inputs (#534).

``models/custom/stroop_with_labels.py`` is the example PsyNeuView points to
for PsyNeuLink's own labels (#459). These tests pin what the docs say about
it: its inputs take 'red', 'green', 'color naming' and 'word reading', a run
written in labels gives the same results as the same run in numbers, and
``response`` is reported as 'red' or 'green' on every trial. The model also
names its ports and has an element-names side file, the other two kinds of
names it is there to show.
"""

from pathlib import Path

from app.services.sandbox_worker import task_introspect, task_run, to_json

MODEL = str(Path(__file__).resolve().parents[2] / "models" / "custom" / "stroop_with_labels.py")
COMP = "stroop_with_labels"

# Congruent and incongruent colour naming, then congruent and incongruent
# word reading: the model file's own congruent_and_incongruent.
LABELLED = {
    "color_input": ["red", "red", "green", "red"],
    "word_input": ["red", "green", "green", "green"],
    "task_input": ["color naming", "color naming", "word reading", "word reading"],
}
RED, GREEN = [1, 0], [0, 1]
COLOR, WORD = [1, 0], [0, 1]
NUMERIC = {
    "color_input": [RED, RED, GREEN, RED],
    "word_input": [RED, GREEN, GREEN, GREEN],
    "task_input": [COLOR, COLOR, WORD, WORD],
}
# Colour naming says the colour, word reading says the word, even when
# the other one disagrees.
EXPECTED_RESPONSES = [["red"], ["red"], ["green"], ["green"]]


def test_model_loads_with_each_nodes_labels():
    result = task_introspect({"file_path": MODEL})
    assert "error" not in result, result.get("error")
    nodes = {n["name"]: n for c in result["compositions"] for n in c["nodes"]}

    def labels(node, side):
        [port] = nodes[node]["labelsDicts"][side]
        return {e["label"]: e["value"] for e in port["labels"]}

    assert labels("color_input", "input") == {"red": RED, "green": GREEN}
    assert labels("word_input", "input") == {"red": RED, "green": GREEN}
    assert labels("task_input", "input") == {"color naming": COLOR, "word reading": WORD}
    assert labels("response", "output") == {"red": RED, "green": GREEN}
    assert "labelsDicts" not in nodes["output"]
    # Port names: the labels sit on the named ports.
    assert nodes["color_input"]["labelsDicts"]["input"][0]["portName"] == "COLOR"
    assert nodes["response"]["labelsDicts"]["output"][0]["portName"] == "CHOICE"


def test_model_loads_with_no_warnings():
    """The example opens with no warning badge in the status line (#588).

    It once carried a ``# PsyNeuLink: 0.18.0.0`` header line, which warned on
    every newer PsyNeuLink (the 1 in the status line). The example is kept
    working with the PsyNeuLink PsyNeuView ships with, so it names none.
    """
    result = task_introspect({"file_path": MODEL})
    assert result.get("warnings", []) == []
    assert result["diagnostics"]["warnings"] == []


def test_element_names_come_from_the_side_file():
    # The third kind of name: PsyNeuView's element names, beside the model.
    from app.services.labels import load_labels

    names = load_labels(MODEL)
    assert names["color_input"]["element_names"] == ["red_ink", "green_ink"]
    assert names["response"]["element_names"] == ["say_red", "say_green"]


def _run(inputs):
    result = task_run({"file_path": MODEL, "composition_name": COMP, "inputs": inputs})
    assert "error" not in result, result.get("error")
    return result


def test_run_by_label_reports_response_by_label():
    result = _run(LABELLED)
    assert len(result["results"]) == 4
    by_node = result["nodeOutputLabels"]
    assert by_node["response"] == [[e] for e in EXPECTED_RESPONSES]


def test_run_by_label_equals_run_by_numbers():
    assert to_json(_run(LABELLED)["results"]) == to_json(_run(NUMERIC)["results"])


def test_the_models_own_inputs_run_and_show_the_stroop_effect():
    # The file's congruent_and_incongruent runs as written, in labels; the
    # graded output layer shows the Stroop effect: an incongruent word leaves
    # less evidence for the named colour than a congruent one.
    import runpy

    ns = runpy.run_path(MODEL)
    comp, output = ns[COMP], ns["output"]
    evidence = []
    for trial in range(4):
        one = {node: [values[trial]] for node, values in ns["congruent_and_incongruent"].items()}
        comp.run(inputs=one)
        red, green = output.parameters.value.get(comp)[0]
        evidence.append(red - green)
    congruent, incongruent = evidence[0], evidence[1]
    assert congruent > incongruent > 0
    assert evidence[2] < 0 and evidence[3] < 0  # word reading says green
