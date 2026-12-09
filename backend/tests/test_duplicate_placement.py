"""A component placed is written once, under a name of its own (#698).

Seen live: putting down several TransferMechanisms quickly left two identical
``New_TransferMechanism_1 = …`` blocks in the code. The writer now refuses a
name the code already assigns, writes a placement it has already written only
once, and takes one change to a file at a time.
"""

import tempfile
import threading
import time
from pathlib import Path

import pytest

from app.services import file_writer
from app.services.file_writer import apply_structural_change, assigned_names, file_edit_lock

TEST_MODEL = str(Path(__file__).parent.parent / "test_model.py")


@pytest.fixture
def tmp_model():
    with tempfile.NamedTemporaryFile(suffix=".py", delete=False, mode="w") as f:
        f.write(Path(TEST_MODEL).read_text())
        f.flush()
        yield f.name
    Path(f.name).unlink(missing_ok=True)


def _add(path: str, var_name: str, **extra) -> str:
    return apply_structural_change(path, {
        "action": "add_node", "var_name": var_name, "type": "TransferMechanism",
        "params": {}, "composition": "stroop_model", **extra,
    })


def test_a_name_the_code_already_assigns_is_refused(tmp_model):
    _add(tmp_model, "New_TransferMechanism_1")
    before = Path(tmp_model).read_text()
    with pytest.raises(ValueError, match="already a name"):
        _add(tmp_model, "New_TransferMechanism_1")
    # Refused, the file is as it was.
    assert Path(tmp_model).read_text() == before
    assert before.count("New_TransferMechanism_1 = pnl.TransferMechanism(") == 1


def test_an_existing_node_name_is_refused(tmp_model):
    with pytest.raises(ValueError, match="'words_input' is already a name"):
        _add(tmp_model, "words_input")


def test_a_wrapping_composition_with_a_taken_name_is_refused(tmp_model):
    with pytest.raises(ValueError, match="already a name"):
        apply_structural_change(tmp_model, {
            "action": "add_node", "var_name": "stroop_model",
            "type": "ParameterEstimationComposition", "params": {}, "composition": "stroop_model",
        })


def test_a_retried_placement_is_written_once(tmp_model):
    first = _add(tmp_model, "New_TransferMechanism_1", placement_id="p-1")
    again = _add(tmp_model, "New_TransferMechanism_1", placement_id="p-1")
    assert again == first
    assert again.count("New_TransferMechanism_1 = pnl.TransferMechanism(") == 1
    assert again.count("stroop_model.add_node(New_TransferMechanism_1)") == 1


def test_a_new_placement_with_a_taken_name_is_still_refused(tmp_model):
    _add(tmp_model, "New_TransferMechanism_1", placement_id="p-1")
    with pytest.raises(ValueError, match="already a name"):
        _add(tmp_model, "New_TransferMechanism_1", placement_id="p-2")


def test_assigned_names_reads_the_top_level_even_when_the_code_does_not_parse():
    assert {"a", "b", "c"} <= assigned_names("a = 1\nb: int = 2\nc, d = 3, 4\nif a == 1:\n    e = 5\n")
    assert "e" not in assigned_names("a = 1\nif a == 1:\n    e = 5\n")
    assert assigned_names("a = 1\nb = (\n") == {"a", "b"}


def test_two_changes_at_once_both_land(tmp_model, monkeypatch):
    """Two writes made together, each slowed between reading and writing the
    file: through the route's lock, neither loses the other's node."""
    real = file_writer.write_generated_source

    def slow_write(*args, **kwargs):
        time.sleep(0.2)
        return real(*args, **kwargs)

    monkeypatch.setattr(file_writer, "write_generated_source", slow_write)

    def place(name: str):
        with file_edit_lock(tmp_model):
            _add(tmp_model, name)

    threads = [threading.Thread(target=place, args=(f"New_TransferMechanism_{i}",)) for i in (1, 2, 3)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(10)
    source = Path(tmp_model).read_text()
    for i in (1, 2, 3):
        assert source.count(f"New_TransferMechanism_{i} = pnl.TransferMechanism(") == 1


def test_the_route_refuses_a_taken_name_with_the_reason(tmp_model):
    from fastapi.testclient import TestClient
    from app.main import app

    resp = TestClient(app).post("/api/model/structural-change", json={
        "file_path": tmp_model,
        "changes": {"action": "add_node", "var_name": "words_input", "type": "TransferMechanism",
                    "params": {}, "composition": "stroop_model"},
    })
    assert resp.status_code == 400, resp.text
    assert "already a name" in resp.json()["detail"]
