"""Convert to Standard Format never changes a model (#806).

It used to write the model out without its weights, conditions and settings,
and say nothing. Now it adds a header and headings to the person's own code
(model_sections.py), and both versions are compared before anything is written
(model_compare.py): the same, or the person is told what would be lost.

The last test converts every bundled and PsyNeuLink Library model: on the
pinned PsyNeuLink in every PR, and nightly on the newest one
(.github/workflows/backend-tests-pip.yml).
"""
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import converter, model_compare
from app.services.model_compare import NotTheSame, differences, require_same
from app.services.sandbox import run_in_sandbox
from tests.every_model import in_its_own_job
from tests.test_model_sections import check_edited, edit, facts, only_added

BACKEND = Path(__file__).parents[1]
client = TestClient(app)

MODEL = """import psyneulink as pnl

a = pnl.ProcessingMechanism(name='a', input_shapes=2)
b = pnl.ProcessingMechanism(name='b', input_shapes=2, function=pnl.Linear(slope=2))
p = pnl.MappingProjection(name='p', sender=a, receiver=b, matrix=[[1, 2], [3, 4]])
comp = pnl.Composition(name='comp', pathways=[a, p, b])
comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 3))
comp.termination_processing = {pnl.TimeScale.TRIAL: pnl.AfterNCalls(b, 2)}
"""


@pytest.fixture
def model(tmp_path):
    path = tmp_path / "model.py"
    path.write_text(MODEL)
    return path


# One thing lost each time, and how it is said.
LOST = {
    "weights": (", matrix=[[1, 2], [3, 4]]", "", "the weights of a → b"),
    "condition": ("comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 3))", "", "the scheduling conditions of b"),
    "condition's number": ("EveryNCalls(a, 3)", "EveryNCalls(a, 2)", "the scheduling conditions of b"),
    "stopping rule": ("AfterNCalls(b, 2)", "AfterNCalls(b, 1)", "the stopping rules of comp"),
    "setting": ("slope=2", "slope=3", "the settings of b (slope)"),
    "name": ("name='b'", "name='c'", "the component b, by that name"),
    "type": ("b = pnl.ProcessingMechanism(", "b = pnl.TransferMechanism(", "the type of b (ProcessingMechanism)"),
}


@pytest.mark.parametrize("old, new, said", LOST.values(), ids=LOST.keys())
def test_what_is_lost_is_found_and_said(model, old, new, said):
    assert old in MODEL
    with pytest.raises(NotTheSame) as e:
        require_same(str(model), MODEL.replace(old, new))
    assert said in e.value.lines


def test_the_same_model_written_another_way_is_the_same(model):
    text = MODEL.replace("[[1, 2], [3, 4]]", "[[1.0, 1 + 1], [3, 4]]").replace("import psyneulink as pnl\n", "import psyneulink as pnl  # x\n")
    assert "are the same" in require_same(str(model), text)
    assert model.read_text() == MODEL


def test_a_function_of_the_persons_own_is_compared_by_what_it_does(tmp_path):
    path = tmp_path / "own.py"
    text = """import psyneulink as pnl
def wave(variable):
    return variable * 2
m = pnl.ProcessingMechanism(name='m', function=wave)
comp = pnl.Composition(name='comp', pathways=[m])
"""
    path.write_text(text)
    assert "are the same" in require_same(str(path), "# moved down\n\n" + text)
    with pytest.raises(NotTheSame, match="the Python function of m"):
        require_same(str(path), text.replace("variable * 2", "variable * 3"))


def test_a_model_whose_trial_never_ends_is_stopped(tmp_path):
    path = tmp_path / "endless.py"
    text = MODEL.replace("pnl.AfterNCalls(b, 2)", "pnl.Never()")
    path.write_text(text)
    assert "a trial doesn't end within" in require_same(str(path), text)


def test_a_run_past_its_time_is_stopped_and_the_settings_still_count(tmp_path, monkeypatch):
    monkeypatch.setattr(model_compare, "RUN_SECONDS", 3)
    path = tmp_path / "slow.py"
    text = """import time
import psyneulink as pnl
def slow(variable):
    time.sleep(30)
    return variable
m = pnl.ProcessingMechanism(name='m', default_variable=[[0.]], function=pnl.UserDefinedFunction(custom_function=lambda variable: variable))
comp = pnl.Composition(name='comp', pathways=[m])
m.function.custom_function = slow
"""
    path.write_text(text)
    assert "didn't finish in time" in require_same(str(path), text)


def test_a_refused_text_is_never_kept_as_the_files_model(model):
    """The worker keeps built models (#468); this one was never in the file."""
    comp = {"file_path": str(model), "composition_name": "comp", "inputs": {"a": [[1.0, 2.0]]}}
    before = run_in_sandbox("run", comp)["results"]
    with pytest.raises(NotTheSame):
        require_same(str(model), MODEL.replace("slope=2", "slope=5"))
    assert run_in_sandbox("run", comp)["results"] == before


def test_the_model_is_built_where_its_file_is(tmp_path):
    (tmp_path / "helper_806.py").write_text("SLOPE = 4\n")
    (tmp_path / "slope.txt").write_text("4")
    path = tmp_path / "model.py"
    text = MODEL.replace("slope=2", "slope=SLOPE * float(open(os.path.join(os.path.dirname(__file__), 'slope.txt')).read())")
    text = "import os\nfrom helper_806 import SLOPE\n" + text
    path.write_text(text)
    assert "are the same" in require_same(str(path), text + "\n# the end\n")


def test_a_refusal_writes_nothing_and_the_page_is_told_why(model, monkeypatch):
    monkeypatch.setattr(converter, "standard_source", lambda source: MODEL.replace(", matrix=[[1, 2], [3, 4]]", ""))
    reply = client.post("/api/model/convert", json={"file_path": str(model)})
    assert reply.status_code == 422, reply.text
    assert reply.json()["detail"]["loses"] == ["the weights of a → b"]
    assert "nothing was changed" in reply.json()["detail"]["message"]
    assert model.read_text() == MODEL
    assert [p.name for p in model.parent.glob("*.py")] == ["model.py"]  # no backup of a conversion that didn't happen


def test_a_file_changed_meanwhile_is_not_written_over(model, monkeypatch):
    def changed_elsewhere(path, text):
        model.write_text(MODEL + "# from another editor\n")
        return ""

    monkeypatch.setattr(model_compare, "require_same", changed_elsewhere)
    with pytest.raises(ValueError, match="changed while it was being converted"):
        converter.convert_to_standard_format(str(model))
    assert model.read_text().endswith("# from another editor\n")


def test_a_renamed_component_is_said_once():
    before = {"composition c": {"components": ["a"], "role of a": ["INPUT"]}, "component a": {"type": "X"}, "port a: in": {"type": "P"}}
    after = {"composition c": {"components": ["a_1"], "role of a_1": ["INPUT"]}, "component a_1": {"type": "X"}, "port a_1: in": {"type": "P"}}
    assert differences(before, after) == ["the component a, by that name"]


def test_a_component_put_into_another_composition_is_a_difference():
    """The model has ``a`` already, in ``c``; in ``d`` too is a change all the
    same, though ``a`` isn't new to the model."""
    before = {
        "composition c": {"components": ["a"]}, "composition d": {"components": ["b"]},
        "component a": {"type": "X"}, "component b": {"type": "X"},
    }
    after = {**before, "composition d": {"components": ["a", "b"]}}
    assert differences(before, after) == ["the components in d (a)"]
    assert differences(after, before) == ["the components in d (a)"]


def test_a_save_during_the_convert_write_waits_and_is_refused(model, monkeypatch):
    """A save that comes in after Convert's last look at the file isn't
    written, to be written over a moment later: it waits for Convert to finish,
    then finds the file changed and is refused (#806)."""
    import threading

    replies = []
    typed = MODEL + "# typed\n"

    def save():
        replies.append(client.post("/api/model/save-source", json={
            "file_path": str(model), "source": typed, "base_source": MODEL}))

    real = converter.write_model_source

    def write(*args, **kwargs):
        saving = threading.Thread(target=save)
        saving.start()
        saving.join(timeout=1.5)
        assert saving.is_alive(), "the save didn't wait for Convert"
        real(*args, **kwargs)
        write.thread = saving

    monkeypatch.setattr(converter, "write_model_source", write)
    reply = client.post("/api/model/convert", json={"file_path": str(model)})
    assert reply.status_code == 200, reply.text
    write.thread.join(timeout=60)
    assert replies and replies[0].status_code == 409, replies and replies[0].text
    assert replies[0].json()["detail"]["reason"] == "stale_buffer"
    assert model.read_text() == reply.json()["source"]


def test_a_condition_that_would_be_added_is_a_difference(model):
    plain = MODEL.replace("comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 3))\n", "")
    model.write_text(plain)
    with pytest.raises(NotTheSame) as e:
        require_same(str(model), MODEL)
    assert "the scheduling conditions of b" in e.value.lines


def test_a_difference_past_the_numbers_sent_back_is_found(tmp_path, monkeypatch):
    """Three trials of 1,800 numbers: the end of the last is past the 5,000
    sent back one by one, and is compared by its hash. A plain Linear function,
    so it runs the same every time, and quickly. Four nodes of 450, not one of
    1,800: PsyNeuLink makes a square matrix as wide as a node for the
    composition's own connections, and one of 1,700 took 1.5 GB to build."""
    from app.services import sandbox

    path = tmp_path / "wide.py"
    text = """import psyneulink as pnl
comp = pnl.Composition(name='comp', nodes=[
    pnl.ProcessingMechanism(name=f'm{i}', input_shapes=450, function=pnl.Linear(intercept=0.5)) for i in range(4)])
"""
    path.write_text(text)
    replies = []

    def kept(name, params, timeout=None):
        replies.append(reply := run_in_sandbox(name, params, timeout=timeout))
        return reply

    monkeypatch.setattr(sandbox, "run_in_sandbox", kept)
    said = require_same(str(path), text)
    runs = [r.get("runs", r) for r in replies if r.get("runs") or "parts" not in r]
    assert "are the same" in said, (said, runs)
    first = runs[0]["comp"]
    assert first["more"][0] == 5400 and len(first["results"]) == 5000

    # Only the last number differs: the first 5,000 agree, so only the hash can tell.
    def last_differs(name, params, timeout=None):
        reply = run_in_sandbox(name, params, timeout=timeout)
        if params.get("run") and "text" in params:
            reply["runs"]["comp"]["more"][1] = "a different hash"
        return reply

    monkeypatch.setattr(sandbox, "run_in_sandbox", last_differs)
    with pytest.raises(NotTheSame, match="results of a short run"):
        require_same(str(path), text)


@pytest.mark.parametrize("run", [False, True])
def test_the_comparison_lets_go_of_its_model(run, tmp_path):
    """The worker that answers is used again. Holding a model until the next
    load replaced it meant two at once, and Convert asks four times in a row:
    a wide model came to 8 GB in CI and was stopped by the run limit (#806)."""
    import gc
    import sys
    import weakref

    import psyneulink as pnl

    from app.services import sandbox_worker

    path = tmp_path / "let_go.py"
    path.write_text("import psyneulink as pnl\ncomp = pnl.Composition(name='let_go', pathways=[pnl.ProcessingMechanism(name='a')])\n")
    built = []
    real = sandbox_worker.load_module

    def load(*args, **kwargs):
        module = real(*args, **kwargs)
        built.append(weakref.ref(module.comp))
        return module

    sandbox_worker.load_module = load
    try:
        sandbox_worker.task_model_facts({"file_path": str(path), "run": run})
    finally:
        sandbox_worker.load_module = real
    gc.collect()
    assert built and built[0]() is None, "the model is still held after the task"
    assert "user_model" not in sys.modules or getattr(sys.modules["user_model"], "comp", None) is None
    assert not [c for c in gc.get_objects() if issubclass(type(c), pnl.Composition) and c.name == "let_go"]


def test_only_the_outermost_composition_is_run(tmp_path):
    path = tmp_path / "deep.py"
    path.write_text("""import psyneulink as pnl
leaf = pnl.Composition(name='leaf', pathways=[pnl.ProcessingMechanism(name='a')])
def middle():
    return pnl.Composition(name='middle', nodes=[leaf])
root = pnl.Composition(name='root', nodes=[middle()])
""")
    assert list(run_in_sandbox("model_facts", {"file_path": str(path), "run": True})["runs"]) == ["root"]


def test_a_run_that_gives_no_answer_is_not_called_a_difference(model, monkeypatch):
    from app.services import sandbox

    def one_side(name, params, timeout=None):
        if params["run"] and "text" in params:
            return {"status": "error", "error": "no answer"}
        return run_in_sandbox(name, params, timeout=timeout)

    monkeypatch.setattr(sandbox, "run_in_sandbox", one_side)
    assert "the short run couldn't be made" in require_same(str(model), MODEL)


# A model that reads its own file sees the original in both builds (#834).
READS_ITSELF = {
    "open(__file__)": "with open(__file__) as f:\n    own = f.read()\n",
    "Path.read_text": "from pathlib import Path\nown = Path(__file__).read_text()\n",
    "inspect.getsource": "import inspect, sys\nown = inspect.getsource(sys.modules[__name__])\n",
    "__loader__.get_source": "own = __loader__.get_source(__name__)\n",
}
# __file__ only to reach a file beside the model is not reading itself.
BESIDE_IT = {
    "os.path.dirname": ("import os\nhere = os.path.join(os.path.dirname(__file__), 'data.csv')\n"
                        "if os.path.exists(here):\n    data = open(here).read()\n"),
    "Path.parent": "from pathlib import Path\nhere = (Path(__file__).parent / 'w.npy')\nhere.exists() and here.read_bytes()\n",
    "a comment": "# own = open(__file__).read()\n",
}


@pytest.mark.parametrize("code", READS_ITSELF.values(), ids=READS_ITSELF.keys())
def test_a_model_that_reads_its_own_file_is_said_to_be_unconfirmed(code, tmp_path):
    path = tmp_path / "model.py"
    path.write_text(MODEL + code)
    assert model_compare.reads_itself(path.read_text())
    said = require_same(str(path), MODEL + code + "# converted\n")
    assert said.endswith(model_compare.READS_ITSELF), said


@pytest.mark.parametrize("code", BESIDE_IT.values(), ids=BESIDE_IT.keys())
def test_a_model_that_only_reaches_a_file_beside_it_is_not_said_to_read_itself(code):
    assert not model_compare.reads_itself(MODEL + code)


def test_a_refused_model_that_reads_itself_says_so_too(tmp_path, monkeypatch):
    path = tmp_path / "model.py"
    path.write_text(MODEL + READS_ITSELF["open(__file__)"])
    monkeypatch.setattr(converter, "standard_source", lambda source: source.replace(", matrix=[[1, 2], [3, 4]]", ""))
    reply = client.post("/api/model/convert", json={"file_path": str(path)})
    assert reply.status_code == 422, reply.text
    detail = reply.json()["detail"]
    assert detail["loses"] == ["the weights of a → b"]
    assert detail["note"] == model_compare.READS_ITSELF
    assert detail["message"].endswith(model_compare.READS_ITSELF)


def test_the_dialog_is_told_nothing_more_for_a_model_that_doesnt_read_itself(model, monkeypatch):
    monkeypatch.setattr(converter, "standard_source", lambda source: MODEL.replace(", matrix=[[1, 2], [3, 4]]", ""))
    reply = client.post("/api/model/convert", json={"file_path": str(model)})
    assert reply.json()["detail"]["note"] is None


def test_input_and_training_sets_are_kept_as_written():
    """The comparison runs a model on inputs of its own, so a person's input
    and training sets are not compared (#834). Convert only adds comments
    and the pnl import, so it can't change them; this keeps it that way."""
    import ast

    text = """from psyneulink import *
a = ProcessingMechanism(name='a', input_shapes=2)
b = ProcessingMechanism(name='b')
comp = AutodiffComposition(name='comp', pathways=[a, b])
stimuli = {a: [[0, 1], [1, 0]]}
training = {
    'inputs': {a: [[0, 1], [1, 0]]},
    'targets': {b: [[1], [0]]},  # one target a trial
    'epochs': 2,
}
comp.run(inputs=stimuli)
"""
    def sets(source: str) -> dict:
        return {stmt.targets[0].id: ast.dump(stmt.value) for stmt in ast.parse(source).body
                if isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Dict)}

    converted = converter.standard_source(text)
    before = sets(converter.convert_star_imports(text)[0])
    assert set(before) == {"stimuli", "training"}
    assert sets(converted) == before
    assert "    'targets': {b: [[1], [0]]},  # one target a trial\n" in converted


def _all_models():
    import psyneulink

    library = Path(psyneulink.__file__).parent / "library" / "models"
    folders = [BACKEND / "demos", BACKEND / "reference_models", library]
    return [p for d in folders for p in sorted(d.glob("*.py")) if p.name != "__init__.py"]


def _bare(text: str) -> str:
    """The model as someone would have written it, without PsyNeuView's header and headings."""
    ours = re.compile(r"# (PsyNeuLink Model File|Format Version:.*|PsyNeuLink: .*|Model: .*|=+|-+"
                      r"|(Mechanisms|Projections|Compositions?|Scheduling)\b.*)$")
    return "\n".join(line for line in text.split("\n") if not ours.match(line))


@in_its_own_job
@pytest.mark.parametrize("source", _all_models(), ids=lambda p: f"{p.parent.name}-{p.stem}")
def test_every_model_converts_and_takes_edits(source, tmp_path):
    """Converted with every line kept, the same model as before; then a node,
    a connection, a condition and a stopping rule are added, as the Components
    panel and the Inspector do."""
    path = tmp_path / source.name
    text = _bare(source.read_text())
    path.write_text(text)
    reply = client.post("/api/model/convert", json={"file_path": str(path)})
    assert reply.status_code == 200, reply.text
    converted = path.read_text()
    problem = run_in_sandbox("model_facts", {"file_path": str(path)})["problem"]
    assert converter.is_standardized_format(converted)
    only_added(text, converted)
    assert path.with_suffix(".original.py").read_text() == text
    assert converter.standard_source(converted) == converted  # nothing more to add

    made = re.search(r"^# Model: (.*)$", converted, re.M)
    if made is None:
        # Made and run inside `if __name__ == "__main__":`.
        assert source.stem in ("MontagueDayanSejnowski96", "Giallanza2024_EGO_Study2")
        return
    comp = made[1]
    if re.search(rf"^{comp} = pnl\.EMComposition\(", converted, re.M):
        return  # PsyNeuLink lets nobody add a node to one
    edit(path, "add_node", var_name="added_806", params={"input_shapes": "1"}, composition=comp)
    edit(path, "add_node", var_name="added_806b", params={"input_shapes": "1"}, composition=comp)
    edit(path, "add_projection", var_name="p_806", sender="added_806", receiver="added_806b", composition=comp)
    edit(path, "set_condition", composition=comp, owner_var="added_806b",
         condition={"type": "EveryNCalls", "args": {"dependency": "added_806", "n": 2}})
    # Some Library scripts stop where they read the results of a run that
    # PsyNeuView leaves out: they still do, at the same place.
    found = check_edited(path, problem and problem["message"])
    assert any("role of added_806b" in v for v in found.values())


@in_its_own_job
@pytest.mark.parametrize("variant", sorted((BACKEND / "tests" / "fixtures" / "equivalence").glob("*_v[234]_*.py")),
                         ids=lambda p: p.stem)
def test_one_model_written_two_ways_is_the_same_once_converted(variant):
    """A star import, other comments and blank lines, another order: the
    converted files differ, as what each person wrote does, the models don't."""
    first = next(variant.parent.glob(re.sub(r"_v\d_.*", "_v1_canonical.py", variant.name)))
    assert differences(facts(first), facts(first, converter.standard_source(variant.read_text()))) == []
