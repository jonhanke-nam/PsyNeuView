"""The examples in models/custom are in the Open menu wherever the models folder is (#543).

They used to show only when the models folder was a checkout's own
``models/``; on a Mac the models folder is elsewhere and the app has no
checkout, so they could be reached only by path. Now ``/api/demos`` lists
them after the demos (marked ``group: "examples"``), and they open the way a
demo does: as a working copy, with their element names, never the bundled
file itself.
"""

from pathlib import Path

from fastapi.testclient import TestClient

from app.api.routes import CUSTOM_EXAMPLES_DIR, DEMOS_DIR
from app.main import app

client = TestClient(app)
EXAMPLE = "stroop_with_labels"


def test_the_examples_folder_is_the_installs_models_custom():
    # backend/ and models/ sit side by side in a checkout and in the Mac app's
    # bundle (the app's fetch script copies both), so this finds them in both.
    assert CUSTOM_EXAMPLES_DIR == DEMOS_DIR.parent.parent / "models" / "custom"
    assert (CUSTOM_EXAMPLES_DIR / f"{EXAMPLE}.py").is_file()


def test_the_examples_are_listed_after_the_demos(monkeypatch, tmp_path):
    # Whatever the user's models folder is.
    monkeypatch.setenv("PSYNEUVIEW_MODELS_DIR", str(tmp_path / "elsewhere"))
    demos = client.get("/api/demos").json()["demos"]
    example = next(d for d in demos if d["name"] == EXAMPLE)
    assert example["group"] == "examples"
    assert example["title"]
    assert Path(example["pristine_path"]) == CUSTOM_EXAMPLES_DIR / f"{EXAMPLE}.py"
    # The demos keep their place, first, and carry no group.
    first_example = demos.index(example)
    assert all("group" not in d for d in demos[:first_example])
    assert any(d["name"] == "simple_stroop" for d in demos[:first_example])


def test_an_example_opens_as_a_working_copy_with_its_element_names():
    r = client.post("/api/demos/reset", json={"demo_name": EXAMPLE})
    assert r.status_code == 200, r.text
    body = r.json()
    working = Path(body["file_path"])
    assert working.name == f"{EXAMPLE}.py"
    assert working.parent != CUSTOM_EXAMPLES_DIR
    assert working.read_text() == (CUSTOM_EXAMPLES_DIR / f"{EXAMPLE}.py").read_text()
    assert (working.parent / f"{EXAMPLE}.elements.yaml").is_file()
    assert len(body["model"]["compositions"]) == 1
    ident = body["identity"]
    assert ident["source"] == "demo" and ident["workingCopy"] is True
    assert ident["original"] == str(CUSTOM_EXAMPLES_DIR / f"{EXAMPLE}.py")


def test_an_examples_pristine_source_is_served_for_reset():
    r = client.get("/api/demos/pristine", params={"name": EXAMPLE})
    assert r.status_code == 200
    assert r.json()["source"] == (CUSTOM_EXAMPLES_DIR / f"{EXAMPLE}.py").read_text()


def test_a_name_that_is_a_path_is_refused():
    assert client.post("/api/demos/reset", json={"demo_name": "../custom/stroop_with_labels"}).status_code == 404
    assert client.get("/api/demos/pristine", params={"name": "../../backend/app/main"}).status_code == 404
