"""Convert to Standard Format never changes a model (#806).

It used to write the model out without its weights, conditions and settings,
and say nothing. Now both are compared first (model_compare.py): the same, or
nothing is written and the person is told what would be lost.

The last test converts every bundled and PsyNeuLink Library model: on the
pinned PsyNeuLink in every PR, and nightly on the newest one
(.github/workflows/backend-tests-pip.yml).
"""
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import converter, model_compare
from app.services.model_compare import NotTheSame, differences, require_same
from app.services.sandbox import run_in_sandbox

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


# One thing lost each time, as the converter loses it, and how it is said.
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


def test_the_scripts_own_runs_are_left_out(tmp_path):
    """The converter used to run the whole script in the server, however long
    its own runs take, with no limit."""
    path = tmp_path / "model.py"
    path.write_text(MODEL.replace("comp.termination_processing = {pnl.TimeScale.TRIAL: pnl.AfterNCalls(b, 2)}",
                                  "comp.run(inputs={a: [[1, 1]]}, termination_processing={pnl.TimeScale.TRIAL: pnl.Never()})"))
    assert "b = pnl.ProcessingMechanism(" in converter.standard_source(str(path))


def test_a_refusal_writes_nothing_and_the_page_is_told_why(model, monkeypatch):
    monkeypatch.setattr(converter, "standard_source", lambda path: MODEL.replace(", matrix=[[1, 2], [3, 4]]", ""))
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


def _all_models():
    import psyneulink

    library = Path(psyneulink.__file__).parent / "library" / "models"
    folders = [BACKEND / "demos", BACKEND / "reference_models", library]
    return [p for d in folders for p in sorted(d.glob("*.py")) if p.name != "__init__.py"]


@pytest.mark.skipif(os.environ.get("PSYNEUVIEW_ASSISTANT_EXPERIMENTAL") == "1", reason="runs in the job without the assistant")
@pytest.mark.parametrize("source", _all_models(), ids=lambda p: f"{p.parent.name}-{p.stem}")
def test_every_model_converts_to_the_same_or_is_refused(source, tmp_path):
    path = tmp_path / source.name
    text = source.read_text()
    path.write_text(text)
    reply = client.post("/api/model/convert", json={"file_path": str(path)})
    if reply.status_code == 200:
        # Checked again here, from the two files themselves.
        original = path.with_suffix(".original.py")
        assert original.read_text() == text
        assert model_compare.require_same(str(original), path.read_text())
    else:
        detail = reply.json()["detail"]
        assert reply.status_code in (400, 422), detail
        assert detail.get("loses") if isinstance(detail, dict) else len(detail) > len("Conversion failed: ")
        assert path.read_text() == text
        assert list(tmp_path.glob("*.original.py")) == []
