"""PsyNeuLink: a component named '' can't be removed from its name registry.

Run: ``python repro_minimal.py`` (any PsyNeuLink up to at least 0.20.2.0).

``remove_instance_from_registry`` checks ``if not (name or component)``, and
the empty string is false, so removing an entry named ``''`` raises
``RegistryError: Must specify a name or component to remove an entry of dict``
and leaves it in place. ``clear_registry()`` removes every entry this way, so
once any component has been named ``''`` every later ``clear_registry()``
raises too. (PsyNeuView hit it: renaming a mechanism in its code editor
passes through ``name=''`` while the old name is typed over, and its
long-lived worker clears the registry before each load.)

Suggested fix, in ``psyneulink/core/globals/registry.py``::

    -    if not (name or component):
    +    if name is None and component is None:
"""

import psyneulink as pnl

pnl.TransferMechanism(name="")  # accepted: a mechanism with an empty name

try:
    pnl.clear_registry()
except pnl.core.globals.registry.RegistryError as e:
    print("first clear_registry():", e)

try:
    pnl.clear_registry()
    print("second clear_registry(): OK")
except pnl.core.globals.registry.RegistryError as e:
    print("second clear_registry() still fails:", e)
