"""The Python script PsyNeuLink makes from an MDF file (#765).

PsyNeuLink writes three things into that script that PsyNeuLink itself then
refuses or takes differently, so a model it exported without complaint can't
be opened again, or runs differently:

 - a tuple comes back as a list: ``(OWNER_VALUE, 0)``, the part of a
   mechanism's value that an output port reads, as ``[OWNER_VALUE, 0]``;
 - a node that learning compares with its target is added with the role
   ``SAMPLE``, which only learning itself may give out;
 - a drift diffusion integrator's one-number variable is written as a row of
   one number. Its clock then isn't put back at the start of a trial, so every
   response time has all the earlier ones added to it.

Each has one right reading, so they are put right here. Used for an import
(routes.py) and for the check before an export (sandbox_worker.py), so the
check reads a file back the way an import will. The faults are PsyNeuLink's:
drop this when a release has them fixed (tests/mdf/test_mdf_script.py says
when).
"""

import re

_OWNER_VALUE_ITEM = re.compile(r"\[(pnl\.OWNER_VALUE), (\d+)\]")
_DRIFT_DIFFUSION = re.compile(r"(pnl\.DriftDiffusionIntegrator\([^()]*default_variable=)\[(\[[^\[\],]*\])\]")
_ADD_NODE = re.compile(r"^(\w+\.add_node\(\w+), (\[.*\]|pnl\.NodeRole\.\w+)\)$", re.MULTILINE)


def _without_learning_roles(match):
    from psyneulink.core.compositions.noderoles import unmodifiable_node_roles

    refused = {role.name for role in unmodifiable_node_roles}
    roles = [r for r in re.findall(r"pnl\.NodeRole\.(\w+)", match[2]) if r not in refused]
    if not roles:
        return f"{match[1]})"
    kept = [f"pnl.NodeRole.{r}" for r in roles]
    return f"{match[1]}, {kept[0] if len(kept) == 1 else '[' + ', '.join(kept) + ']'})"


def script_from_mdf(path: str) -> str:
    """PsyNeuLink's script for the MDF file at ``path``, as PsyNeuLink can run it."""
    from psyneulink.core.globals.mdf import generate_script_from_mdf

    script = generate_script_from_mdf(path) or ""
    script = _OWNER_VALUE_ITEM.sub(r"(\1, \2)", script)
    script = _DRIFT_DIFFUSION.sub(r"\1\2", script)
    return _ADD_NODE.sub(_without_learning_roles, script)
