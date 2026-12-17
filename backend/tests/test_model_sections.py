"""Standard format's header and headings in code of any order, and the edits
that look for those headings (#806).

Each edit has to find its place also when a section is empty, when the code
stands in an unusual order, and when the model is run at the end of the file.
"""
import re
from pathlib import Path

import pytest

from app.services import file_writer, schedule_writer
from app.services.converter import is_standardized_format, standard_source
from app.services.model_sections import _kind_of_name
from app.services.sandbox import run_in_sandbox

ADDED = re.compile(r"# (PsyNeuLink Model File|Format Version: 1\.0|PsyNeuLink: .*|Model: \w+|=+"
                   r"|Mechanisms|Projections|Compositions|Scheduling)$|import psyneulink as pnl$|$")


def only_added(before: str, after: str) -> None:
    """Every line of ``before`` is in ``after``, in order; the rest is ours."""
    left = iter(before.split("\n"))
    want = next(left, None)
    for line in after.split("\n"):
        if line == want:
            want = next(left, None)
        else:
            assert ADDED.match(line.rstrip("\r")), f"not ours: {line!r}"
    assert want is None, f"lost from here: {want!r}"


def facts(path, text: str | None = None, problem: str | None = None) -> dict:
    """What the model is made of. It has to build to the end of the file, or
    to the ``problem`` that it had before."""
    answer = run_in_sandbox("model_facts", {"file_path": str(path), **({"text": text} if text is not None else {})})
    assert answer.get("parts"), answer
    assert (answer["problem"] or {}).get("message") == problem, answer["problem"]
    return answer["parts"]


def edit(path, action: str, **changes) -> None:
    file_writer.apply_structural_change(str(path), {"action": action, **changes})


def check_edited(path, problem: str | None = None) -> dict:
    found = facts(path, problem=problem)
    assert "component added_806" in found
    assert any(part.startswith("projection") and "added_806" in part and "added_806b" in part for part in found), list(found)
    conditions = [v for part in found.values() for k, v in part.items() if k == "condition of added_806b"]
    assert conditions and "EveryNCalls" in str(conditions[0]), conditions
    return found


# Code in orders PsyNeuView wouldn't write itself.
ORDERS = {
    "composition first": """import psyneulink as pnl
comp = pnl.Composition(name='comp')
a = pnl.ProcessingMechanism(name='a')
b = pnl.ProcessingMechanism(name='b')
comp.add_node(a)
comp.add_node(b)
comp.add_projection(pnl.MappingProjection(name='p'), sender=a, receiver=b)
""",
    "connections between the mechanisms": """import psyneulink as pnl
a = pnl.ProcessingMechanism(name='a')
b = pnl.ProcessingMechanism(name='b')
p = pnl.MappingProjection(name='p', sender=a, receiver=b)
# the last one
c = pnl.ProcessingMechanism(name='c')
comp = pnl.Composition(name='comp', pathways=[a, p, b])
comp.add_node(c)
""",
    "everything in one call": """import psyneulink as pnl
comp = pnl.Composition(name='comp', pathways=[pnl.ProcessingMechanism(name='a'), pnl.ProcessingMechanism(name='b')])
""",
    "built in a function": """import psyneulink as pnl

def make():
    # inside
    a = pnl.ProcessingMechanism(name='a')
    return pnl.Composition(name='comp', pathways=[a]), a

comp, a = make()
""",
    "mechanisms in a loop": """import psyneulink as pnl
nodes = []
for i in range(3):
    nodes.append(pnl.ProcessingMechanism(name=f'n{i}'))
comp = pnl.Composition(name='comp', nodes=nodes)
""",
    "run, then scheduled, then run again": """import psyneulink as pnl
a = pnl.ProcessingMechanism(name='a')
b = pnl.ProcessingMechanism(name='b')
comp = pnl.Composition(name='comp', pathways=[a, b])
inputs = {a: [[1]]}
comp.run(inputs=inputs)

comp.scheduler.add_condition(b, pnl.EveryNCalls(a, 2))
if __name__ == "__main__":
    comp.run(inputs=inputs)
    print(comp.results)
""",
    "calls over several lines": """import psyneulink as pnl
a = pnl.ProcessingMechanism(
    name='a',
)
comp = pnl.Composition(
    name='comp',
)
comp.add_node(
    a,
    required_roles=[
        pnl.NodeRole.INPUT,
    ],
)
""",
    "two statements on a line": """import psyneulink as pnl; import numpy as np
size = 1; a = pnl.ProcessingMechanism(name='a', input_shapes=size)
comp = pnl.Composition(name='comp'); comp.add_node(a)
""",
    "headings in a text": '''import psyneulink as pnl
NOTES = """
# ====
# Mechanisms
# ====
# Compositions
"""
a = pnl.ProcessingMechanism(name='a')
comp = pnl.Composition(name='comp', nodes=[a])
''',
    "its own headings in another order": """import psyneulink as pnl
# ====
# Compositions
# ====
comp = pnl.Composition(name='comp')
# ====
# Projections
# ====
# ====
# Mechanisms
# ====
a = pnl.ProcessingMechanism(name='a')
comp.add_node(a)
""",
    "imported by name": '''#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""My model."""
from __future__ import annotations
from psyneulink import Composition, ProcessingMechanism

a = ProcessingMechanism(name='a')
comp = Composition(name='comp', pathways=[a])
''',
    "no line end": """import psyneulink as pnl
a = pnl.ProcessingMechanism(name='a')
comp = pnl.Composition(name='comp', pathways=[a])""",
    # #834: the Composition is made on the import's own line...
    "all on one line": """import psyneulink as pnl; comp = pnl.Composition(name="comp")
""",
    # ...or when a function is defined, as its default argument.
    "made as a default argument": """import psyneulink as pnl

def make(comp=pnl.Composition(name="comp")):
    return comp

comp = make()
""",
}


@pytest.mark.parametrize("text", ORDERS.values(), ids=ORDERS.keys())
def test_code_in_any_order_converts_and_takes_every_edit(text, tmp_path):
    path = tmp_path / "model.py"
    path.write_text(text)
    converted = standard_source(text)
    assert is_standardized_format(converted)
    only_added(text, converted)
    assert standard_source(converted) == converted
    assert facts(path, converted) == facts(path)

    path.write_text(converted)
    edit(path, "add_node", var_name="added_806", params={}, composition="comp")
    edit(path, "add_node", var_name="added_806b", params={}, composition="comp")
    edit(path, "add_projection", var_name="p_806", sender="added_806", receiver="added_806b", composition="comp")
    edit(path, "set_condition", composition="comp", owner_var="added_806b",
         condition={"type": "EveryNCalls", "args": {"dependency": "added_806", "n": 2}})
    edit(path, "set_stop", composition="comp", scale="TRIAL",
         condition={"type": "AfterNCalls", "args": {"dependency": "added_806", "n": 4}})
    edit(path, "set_scheduler_mode", composition="comp", mode="EXACT_TIME")
    found = check_edited(path)
    assert "AfterNCalls" in str([v for k, v in found["composition comp"].items() if k.startswith("stopping rule for ")])
    only_added_lines = path.read_text()
    for line in text.split("\n"):
        assert line in only_added_lines  # nothing of the person's is gone


def test_an_edit_lands_under_its_heading():
    text = standard_source(ORDERS["everything in one call"])
    node = file_writer._add_node(text, {"var_name": "c", "type": "ProcessingMechanism", "composition": "comp"})
    assert node.index("# Mechanisms") < node.index("c = pnl.Proc") < node.index("# Projections")
    both = file_writer._add_node(node, {"var_name": "d", "type": "ProcessingMechanism", "composition": "comp"})
    p = file_writer._add_projection(both, {"var_name": "p", "sender": "c", "receiver": "d", "composition": "comp"})
    assert p.index("# Projections") < p.index("p = pnl.Mapp") < p.index("# Compositions") < p.index("comp.add_projection(p)")


def test_a_schedule_is_set_before_the_model_runs():
    text = standard_source(ORDERS["run, then scheduled, then run again"])
    out = schedule_writer.apply(text, {"action": "set_condition", "composition": "comp", "owner_var": "a",
                                       "condition": {"type": "Always"}})
    assert out.index("comp.scheduler.add_condition(a") < out.index('if __name__ == "__main__"')
    assert "\n# Scheduling\n" in text


def test_every_condition_is_kept():
    text = (Path(__file__).parent / "fixtures" / "equivalence" / "scheduling_demo_conditions.py").read_text()
    only_added(text, standard_source(text))


def test_line_endings_and_the_top_of_the_file_are_kept():
    text = ORDERS["imported by name"].replace("\n", "\r\n")
    out = standard_source(text)
    assert out.startswith("#!/usr/bin/env python\r\n# -*- coding: utf-8 -*-\r\n# PsyNeuLink Model File\r\n")
    assert out.count("\n") == out.count("\r\n")
    assert "from __future__ import annotations\r\nfrom psyneulink import Composition, ProcessingMechanism\r\nimport psyneulink as pnl\r\n" in out


def test_a_protected_file_stays_protected():
    from app.services import protection_line

    out = standard_source("# PsyNeuView: protected\n" + ORDERS["no line end"])
    assert protection_line.level_in_source(out) == protection_line.PROTECTED


def test_pnl_used_for_something_else_is_refused():
    with pytest.raises(ValueError, match="uses the name pnl for something else"):
        standard_source("from psyneulink import Composition\npnl = 3\ncomp = Composition(name='comp')\n")


def test_psyneulinks_classes_are_known_by_their_names():
    """model_sections reads a file without PsyNeuLink, by the classes' names."""
    import inspect

    import psyneulink as pnl

    bases = {"mechanism": pnl.Mechanism, "projection": pnl.Projection, "composition": pnl.Composition}
    for name, cls in vars(pnl).items():
        if inspect.isclass(cls) and not name.endswith(("_Base", "_Proj")):
            kind = next((k for k, base in bases.items() if issubclass(cls, base)), None)
            assert _kind_of_name(name) == kind, name
