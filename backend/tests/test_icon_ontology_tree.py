"""The class trees in docs/icon-ontology.md match PsyNeuLink's own (#630).

The icon ontology draws PsyNeuLink's class hierarchy for mechanisms,
projections, compositions and ports. It had drifted: AGTControlMechanism sat
under OptimizationControlMechanism (PsyNeuLink has it under ControlMechanism),
AutoAssociativeProjection sat directly under the pathway base class
(PsyNeuLink has it under MaskedMappingProjection), and DDM and LeabraMechanism
were missing.

This test reads each tree from the document and checks every class against
PsyNeuLink: it must exist, and the parent drawn for it must be its nearest
ancestor among the classes the tree draws. (The trees leave out PsyNeuLink's
internal layers, such as Mechanism_Base, so "nearest drawn ancestor" rather
than the direct base class.) It also checks that every component the
Components panel offers in these four groups is drawn.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import pytest

pnl = pytest.importorskip("psyneulink")

REPO = Path(__file__).resolve().parents[2]
DOC = REPO / "docs" / "icon-ontology.md"
PNL_TYPES = REPO / "frontend" / "src" / "constants" / "pnlTypes.ts"
SECTIONS = ("Mechanisms", "Projections", "Compositions", "Ports")


def _pnl_class(name: str):
    """A PsyNeuLink class by name, from the package or any of its modules."""
    cls = getattr(pnl, name, None)
    if cls is not None:
        return cls
    for mod in list(sys.modules.values()):
        if getattr(mod, "__name__", "").startswith("psyneulink") and isinstance(getattr(mod, name, None), type):
            return getattr(mod, name)
    return None


def _trees() -> dict[str, list[tuple[str, str | None]]]:
    """Each section's (class, drawn parent) pairs, in the order drawn."""
    text = DOC.read_text(encoding="utf-8")
    out: dict[str, list[tuple[str, str | None]]] = {}
    for section in SECTIONS:
        m = re.search(rf"^### {section}\s*\n+```\n(.*?)```", text, re.S | re.M)
        assert m, f"icon-ontology.md has no class tree under '### {section}'"
        pairs: list[tuple[str, str | None]] = []
        stack: list[tuple[int, str]] = []  # (column, class) of open ancestors
        for line in m.group(1).splitlines():
            if not line.strip():
                continue
            at = line.find("+-- ")
            col, name = (at, line[at + 4:].split()[0]) if at >= 0 else (-1, line.split()[0])
            while stack and stack[-1][0] >= col:
                stack.pop()
            pairs.append((name, stack[-1][1] if stack else None))
            stack.append((col, name))
        out[section] = pairs
    return out


TREES = _trees()
ALL_DRAWN = {name for pairs in TREES.values() for name, _ in pairs}


@pytest.mark.parametrize(
    "name,parent",
    [pair for pairs in TREES.values() for pair in pairs if pair[1] is not None],
    ids=lambda v: str(v),
)
def test_each_class_sits_under_its_nearest_drawn_ancestor(name: str, parent: str) -> None:
    cls = _pnl_class(name)
    assert cls is not None, f"{name} is not a PsyNeuLink class"
    drawn_ancestors = [
        a for a in ALL_DRAWN
        if a != name and (ac := _pnl_class(a)) is not None and issubclass(cls, ac)
    ]
    # The nearest is the drawn ancestor that every other drawn ancestor is above.
    nearest = [a for a in drawn_ancestors if all(issubclass(_pnl_class(a), _pnl_class(b)) for b in drawn_ancestors)]
    assert nearest, f"{name} has no drawn ancestor in PsyNeuLink"
    assert parent == nearest[0], f"{name} is drawn under {parent}; in PsyNeuLink its nearest drawn ancestor is {nearest[0]}"


def test_every_panel_component_in_these_groups_is_drawn() -> None:
    """The panel's mechanisms, projections, compositions and ports all appear."""
    src = PNL_TYPES.read_text(encoding="utf-8")
    groups = re.split(r'\n  \{\n    id: "', src)
    offered: set[str] = set()
    for g in groups:
        if g.split('"', 1)[0] in {"mechanisms", "projections", "compositions", "ports"}:
            offered |= set(re.findall(r'def: \{ type: "(\w+)"', g))
    assert offered, "found no components in pnlTypes.ts"
    missing = sorted(offered - ALL_DRAWN)
    assert not missing, f"icon-ontology.md's class trees leave out: {missing}"
