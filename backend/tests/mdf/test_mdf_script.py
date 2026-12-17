"""The repairs to PsyNeuLink's script from MDF (#765, app/services/mdf_script.py)."""
import pytest

from app.services import mdf_script

RAW = """import psyneulink as pnl

c = pnl.Composition(name='c')
m = pnl.TransferMechanism(name='m', output_ports=[{pnl.VARIABLE: [pnl.OWNER_VALUE, 0]}], x=[pnl.OWNER_VALUE, m])

d = pnl.DDM(name='d', function=pnl.DriftDiffusionIntegrator(noise=0.5, default_variable=[[0.0]]), default_variable=[[0.0]])
c.add_node(m, pnl.NodeRole.SAMPLE)
c.add_node(n, pnl.NodeRole.OUTPUT)
c.add_node(o, [pnl.NodeRole.SAMPLE, pnl.NodeRole.OUTPUT])
"""


def test_only_what_psyneulink_refuses_is_changed(monkeypatch):
    from psyneulink.core.globals import mdf

    monkeypatch.setattr(mdf, "generate_script_from_mdf", lambda path: RAW)
    lines = mdf_script.script_from_mdf("any.json").splitlines()
    assert lines[3] == RAW.splitlines()[3].replace("[pnl.OWNER_VALUE, 0]", "(pnl.OWNER_VALUE, 0)")
    assert lines[5:] == [
        RAW.splitlines()[5].replace("default_variable=[[0.0]]), ", "default_variable=[0.0]), "),
        "c.add_node(m)",
        "c.add_node(n, pnl.NodeRole.OUTPUT)",
        "c.add_node(o, pnl.NodeRole.OUTPUT)",
    ]


MODELS = {
    "a port that reads part of a mechanism's value": """
import psyneulink as pnl
m = pnl.TransferMechanism(name='m', input_shapes=2, output_ports=[
    pnl.RESULT, {pnl.NAME: 'E', pnl.VARIABLE: (pnl.OWNER_VALUE, 0),
                 pnl.FUNCTION: pnl.Stability(default_variable=[0., 0.], metric=pnl.ENERGY, matrix=[[0., -4.], [-4., 0.]])}])
comp = pnl.Composition(name='comp', pathways=[m])
""",
    "a node that learning compares with its target": """
import psyneulink as pnl
a = pnl.TransferMechanism(name='a', input_shapes=3)
b = pnl.TransferMechanism(name='b', input_shapes=3)
comp = pnl.Composition(name='comp')
comp.add_td_learning_pathway([a, b], learning_rate=0.2)
""",
}


@pytest.mark.parametrize("source", MODELS.values(), ids=MODELS.keys())
def test_psyneulink_still_needs_the_repair(source, tmp_path):
    """When this fails because PsyNeuLink's own script runs, the repair can go."""
    import psyneulink as pnl
    from psyneulink.core.globals.mdf import generate_script_from_mdf

    from app.services.sandbox_worker import _mdf_text

    model: dict = {}
    exec(source, model)
    file = tmp_path / "model.json"
    file.write_text(_mdf_text(model["comp"], "json"))
    pnl.clear_registry()
    with pytest.raises(Exception):
        exec(generate_script_from_mdf(str(file)), {})
    pnl.clear_registry()
    exec(mdf_script.script_from_mdf(str(file)), {})


def test_response_times_start_again_each_trial(tmp_path):
    """An imported drift diffusion model used to add each trial's time to the last."""
    import numpy as np
    import psyneulink as pnl
    from psyneulink.core.globals.mdf import generate_script_from_mdf

    from app.services.sandbox_worker import _mdf_text

    ddm = pnl.DDM(name="decision", function=pnl.DriftDiffusionIntegrator(threshold=5))
    comp = pnl.Composition(name="comp", pathways=[ddm])
    file = tmp_path / "model.json"
    file.write_text(_mdf_text(comp, "json"))

    def times(script):
        pnl.clear_registry()
        model: dict = {}
        exec(script, model)
        model["comp"].run(inputs={model["decision"]: [[1.0]] * 4})
        return np.squeeze(np.array(model["comp"].results, dtype=float))[:, 1].tolist()

    assert times(mdf_script.script_from_mdf(str(file))) == [5, 5, 5, 5]
    # When this fails, PsyNeuLink has it right and the repair can go.
    assert times(generate_script_from_mdf(str(file))) != [5, 5, 5, 5]
