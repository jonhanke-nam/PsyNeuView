"""The form a ParameterEstimationComposition's search spaces take (#893).

PsyNeuLink 0.20 and 0.21 take a bare list of values for each parameter
(``{("slope", A): [1, 2]}``). Its devel, from commit b41bfb142e on, refuses
one and wants a dictionary: ``{'bounds': (lo, hi)}``, ``{'bounds': (lo, hi),
'step': s}`` or ``{'values': [...]}``. The model runner finds out which by
asking PsyNeuLink itself, and the Components panel's dialog shows that form.
"""

import importlib.machinery
import sys
import types
import warnings

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import sandbox_worker
from app.services.sandbox_worker import pec_parameter_space_form

client = TestClient(app)

MODULE = "psyneulink.core.components.functions.nonstateful.parameterspace"

TWO_NODES = """import psyneulink as pnl

A = pnl.ProcessingMechanism(name='A', input_shapes=[1])
B = pnl.ProcessingMechanism(name='B', input_shapes=[1])

comp = pnl.Composition(name='comp')
comp.add_node(A)
comp.add_node(B)
comp.add_projection(sender=A, receiver=B)
"""

#: The same search, for the default solver (differential evolution), in each form.
SPACES = {
    "list": '{("slope", A): [1, 2]}',
    "dict": '{("slope", A): {"bounds": (1, 2)}}',
}


def _fake_reader(monkeypatch, parse):
    mod = types.ModuleType(MODULE)
    mod._parse_parameter_space = parse
    monkeypatch.setitem(sys.modules, MODULE, mod)


def _refuses(spec):
    raise ValueError("PEC parameter spaces must be explicit dictionaries")


def _accepts(spec):
    return spec


def _accepts_with_a_warning(spec):
    warnings.warn("bare lists are deprecated", FutureWarning)
    return spec


@pytest.mark.parametrize(
    "parse,form",
    [(_refuses, "dict"), (_accepts, "list"), (_accepts_with_a_warning, "dict")],
    ids=["refuses a list", "accepts a list", "accepts a list with a warning"],
)
def test_the_check_asks_psyneulinks_own_reader(monkeypatch, parse, form):
    _fake_reader(monkeypatch, parse)
    assert pec_parameter_space_form() == form


def test_without_the_reader_it_is_the_list_form(monkeypatch):
    """Released PsyNeuLink up to 0.21 has no parameterspace module."""
    monkeypatch.setitem(sys.modules, MODULE, None)  # import raises ImportError
    monkeypatch.setattr(sandbox_worker.importlib.util, "find_spec", lambda name: None)
    assert pec_parameter_space_form() == "list"


def test_a_renamed_reader_still_means_the_dictionary_form(monkeypatch):
    """The module there but its reader renamed: still a newer PsyNeuLink."""
    mod = types.ModuleType(MODULE)
    mod.__spec__ = importlib.machinery.ModuleSpec(MODULE, None)
    monkeypatch.setitem(sys.modules, MODULE, mod)
    assert pec_parameter_space_form() == "dict"


@pytest.fixture(scope="module")
def form():
    resp = client.get("/api/palette/availability")
    assert resp.status_code == 200, resp.text
    return resp.json()["pec_parameter_spaces"]


def test_the_server_says_which_form_the_psyneulink_in_use_wants(form):
    assert form in ("list", "dict")
    try:
        import psyneulink  # noqa: F401
    except ImportError:
        pytest.skip("PsyNeuLink isn't installed here")
    # The model runner uses this server's PsyNeuLink in these tests.
    assert form == pec_parameter_space_form()


@pytest.mark.parametrize("written", ["list", "dict"])
def test_a_pec_written_in_the_form_named_is_made(tmp_path, form, written):
    if written != form:
        pytest.skip(f"this PsyNeuLink wants the {form} form")
    model = tmp_path / "two_nodes.py"
    model.write_text(TWO_NODES)
    resp = client.post("/api/model/structural-change", json={
        "file_path": str(model),
        "changes": {
            "action": "add_node",
            "var_name": "pec",
            "type": "ParameterEstimationComposition",
            "params": {
                "parameters": SPACES[written],
                "outcome_variables": "[B]",
                "optimization_function": "pnl.PECOptimizationFunction(method='differential_evolution')",
            },
            "composition": "comp",
        },
    })
    assert resp.status_code == 200, resp.text
    resp = client.post("/api/model/load", json={"file_path": str(model)})
    assert resp.status_code == 200, resp.text[:600]
    assert not resp.json()["model"].get("error"), resp.json()["model"].get("error")
