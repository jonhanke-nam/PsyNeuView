"""Clear PsyNeuLink's name registries, even when a component has an empty name (#632).

PsyNeuView loads every model in a long-lived worker, so it clears PsyNeuLink's
process-wide name registries before each load; otherwise a reload would
re-register the names and number them (``STATE`` -> ``STATE-1``, #642).

``psyneulink.clear_registry()`` cannot remove a component whose name is the
empty string. ``remove_instance_from_registry`` checks ``if not (name or
component)``, and ``''`` is false, so it raises ``RegistryError: Must specify a
name or component to remove an entry of dict`` and the entry stays. From then
on every clear raises the same error, so every load in that worker fails until
the server is restarted.

Renaming a mechanism in the code editor reaches that state on the way: select
the text inside ``name='COLOR INPUT'``, type, and the first save holds
``name=''``. That load succeeds, and every load after it fails, even of a
different model and after a page reload.

The upstream fix is a one-word change in PsyNeuLink (test ``name is None``
rather than ``not name``). Until every PsyNeuLink the app supports carries it,
this removes empty-named entries itself and then clears as normal.
"""

from __future__ import annotations

from typing import Any


def clear_registries(pnl: Any) -> None:
    """``pnl.clear_registry()``, tolerating components named ``''``."""
    try:
        pnl.clear_registry()
        return
    except Exception as first:  # noqa: BLE001 — PsyNeuLink's RegistryError
        if not _drop_empty_names(pnl.primary_registries):
            raise first
    pnl.clear_registry()


def _drop_empty_names(registries: list[dict], seen: set[int] | None = None) -> bool:
    """Remove every empty-named entry, in these registries and their components'
    port registries. True when any was removed."""
    seen = set() if seen is None else seen
    dropped = False
    for registry in registries:
        if not isinstance(registry, dict) or id(registry) in seen:
            continue
        seen.add(id(registry))
        for category in list(registry):
            entry = registry[category]
            instances = getattr(entry, "instanceDict", None)
            if not isinstance(instances, dict):
                continue
            for name, component in list(instances.items()):
                ports = getattr(component, "_portRegistry", None)
                if isinstance(ports, dict) and _drop_empty_names([ports], seen):
                    dropped = True
                if name:
                    continue
                del instances[name]
                entry = entry._replace(instanceCount=max(0, entry.instanceCount - 1))
                registry[category] = entry
                dropped = True
    return dropped
