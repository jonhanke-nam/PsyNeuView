"""Save a converted copy as… (#806): a model that can't be changed where it
is, such as one in the PsyNeuLink that PsyNeuView installed, is converted into
a new file. The copy is built where it goes and compared with the original
before it is written; the original is never touched."""
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app
from app.services import converter

client = TestClient(app)

MODEL = """import psyneulink as pnl

a = pnl.ProcessingMechanism(name='a', input_shapes=2)
b = pnl.ProcessingMechanism(name='b', input_shapes=2, function=pnl.Linear(slope=2))
p = pnl.MappingProjection(name='p', sender=a, receiver=b, matrix=[[1, 2], [3, 4]])
comp = pnl.Composition(name='comp', pathways=[a, p, b])
"""


def _save(original: Path, folder: Path, source: str = MODEL, **more):
    return client.post("/api/models/save-as", json={
        "source": source, "file_name": "converted", "directory": str(folder),
        "source_path": str(original), "convert": True, **more,
    })


def _original(tmp_path: Path, text: str = MODEL) -> Path:
    path = tmp_path / "installed" / "model.py"
    path.parent.mkdir()
    path.write_text(text)
    return path


def test_the_copy_is_converted_and_the_original_stays_as_it_was(tmp_path):
    original = _original(tmp_path)
    reply = _save(original, tmp_path / "mine")
    assert reply.status_code == 200, reply.text
    copy = Path(reply.json()["file_path"])
    assert copy == tmp_path / "mine" / "converted.py"
    text = copy.read_text()
    assert converter.is_standardized_format(text)
    assert all(line in text.splitlines() for line in MODEL.splitlines())
    assert "are the same" in reply.json()["compared"]
    assert reply.json()["source"] == text
    assert reply.json()["model"]["compositions"][0]["name"] == "comp"
    assert original.read_text() == MODEL
    assert sorted(p.name for p in original.parent.iterdir()) == ["model.py"]  # no backup beside it


def test_a_copy_that_would_differ_is_not_written(tmp_path, monkeypatch):
    original = _original(tmp_path)
    monkeypatch.setattr(converter, "standard_source", lambda source: source.replace(", matrix=[[1, 2], [3, 4]]", ""))
    reply = _save(original, tmp_path / "mine")
    assert reply.status_code == 422, reply.text
    detail = reply.json()["detail"]
    assert detail["loses"] == ["the weights of a → b"]
    assert "it wasn't saved" in detail["message"]
    assert not (tmp_path / "mine" / "converted.py").exists()
    assert original.read_text() == MODEL


def test_the_copy_is_built_where_it_goes(tmp_path):
    """A helper beside the original isn't beside the copy: the copy wouldn't
    build there, so it isn't written, and the reason is given."""
    original = _original(tmp_path, "from helper_806c import SLOPE\n" + MODEL.replace("slope=2", "slope=SLOPE"))
    (original.parent / "helper_806c.py").write_text("SLOPE = 4\n")
    source = original.read_text()
    reply = _save(original, tmp_path / "elsewhere", source=source)
    assert reply.status_code == 422, reply.text
    assert "helper_806c" in reply.json()["detail"]["message"]
    assert not (tmp_path / "elsewhere" / "converted.py").exists()
    # Beside the original it builds, and is the same model.
    beside = _save(original, original.parent, source=source)
    assert beside.status_code == 200, beside.text
    assert original.read_text() == source


def test_code_not_saved_is_what_is_converted(tmp_path):
    """The editor's text, which may differ from the file, is the original compared."""
    original = _original(tmp_path)
    typed = MODEL.replace("slope=2", "slope=5")
    reply = _save(original, tmp_path / "mine", source=typed)
    assert reply.status_code == 200, reply.text
    assert "slope=5" in Path(reply.json()["file_path"]).read_text()
    assert original.read_text() == MODEL


def test_a_name_taken_is_asked_about_first(tmp_path):
    original = _original(tmp_path)
    (tmp_path / "mine").mkdir()
    (tmp_path / "mine" / "converted.py").write_text("# mine\n")
    reply = _save(original, tmp_path / "mine")
    assert reply.status_code == 409
    assert (tmp_path / "mine" / "converted.py").read_text() == "# mine\n"


def test_a_converted_copy_needs_its_original(tmp_path):
    reply = client.post("/api/models/save-as", json={
        "source": MODEL, "file_name": "x", "directory": str(tmp_path), "convert": True})
    assert reply.status_code == 400
    assert not (tmp_path / "x.py").exists()
