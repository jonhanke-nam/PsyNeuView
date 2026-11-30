"""Read a Mechanism's PsyNeuLink value labels into a plain, per-port form (#459).

PsyNeuLink lets a Mechanism name whole port values with labels, set through
``params={pnl.INPUT_LABELS_DICT: {...}}`` and ``pnl.OUTPUT_LABELS_DICT``
(see "Value Label Dictionaries" in PsyNeuLink's ``mechanism.py``). The stored
dictionaries, ``input_labels_dict`` and ``output_labels_dict``, come in two
spellings:

* per port: ``{<port name or index>: {label: value, ...}, ...}``
* the port-0 shorthand: ``{label: value, ...}``, which applies to the
  first port only.

PsyNeuLink also merges any plain ``label: value`` entries of a mixed
dictionary into port 0 (``Mechanism._get_standardized_label_dict``). This
module follows the same rules, so what the Inspector shows is what PsyNeuLink
will accept as input, and returns::

    {"input": [group, ...], "output": [group, ...]}

where each group is::

    {"portIndex": 0, "portName": "A", "fromShorthand": False,
     "labels": [{"label": "red", "value": [1, 0, 0]}, ...]}

``portIndex`` and ``portName`` are ``None`` when a key names no port of the
Mechanism (PsyNeuLink accepts such a key when the model is built and fails
only when the label is used). A value that cannot be shown as JSON numbers is
returned as ``None`` with its text in ``valueText``.

Nothing here imports PsyNeuLink, so the sandbox worker and the in-process
introspector can both use it.
"""

from __future__ import annotations

from numbers import Number
from typing import Any

import numpy as np


def _json_value(value: Any) -> tuple[Any, str | None]:
    """Return ``(json_value, None)``, or ``(None, text)`` when not plain numbers."""
    try:
        array = np.asarray(value)
    except Exception:
        return None, repr(value)
    if array.dtype.kind in "biuf":
        if array.dtype.kind == "f" and not np.all(np.isfinite(array)):
            return None, repr(value)
        return array.tolist(), None
    return None, repr(value)


def _label_entries(mapping: dict) -> list[dict]:
    entries = []
    for label, value in mapping.items():
        json_value, text = _json_value(value)
        entry = {"label": str(label), "value": json_value}
        if text is not None:
            entry["valueText"] = text
        entries.append(entry)
    return entries


def _resolve_port(key: Any, ports: list) -> tuple[int | None, str | None]:
    """Find the port a per-port key names: an index, a name, or the port itself."""
    if isinstance(key, Number) and not isinstance(key, bool):
        index = int(key)
        if 0 <= index < len(ports):
            return index, ports[index].name
        return None, None
    for index, port in enumerate(ports):
        if key is port or (isinstance(key, str) and key == port.name):
            return index, port.name
    return None, None


def _groups(labels_dict: Any, ports: list) -> list[dict]:
    if not isinstance(labels_dict, dict) or not labels_dict:
        return []
    per_port: list[dict] = []
    shorthand: dict = {}
    for key, value in labels_dict.items():
        if isinstance(value, dict):
            index, name = _resolve_port(key, ports)
            group = {
                "portIndex": index,
                "portName": name,
                "fromShorthand": False,
                "labels": _label_entries(value),
            }
            if index is None:
                group["portKey"] = str(getattr(key, "name", key))
            per_port.append(group)
        else:
            shorthand[key] = value
    if shorthand:
        per_port.append({
            "portIndex": 0 if ports else None,
            "portName": ports[0].name if ports else None,
            "fromShorthand": True,
            "labels": _label_entries(shorthand),
        })
    # Port order, with any key that names no port last.
    per_port.sort(key=lambda g: (g["portIndex"] is None, g["portIndex"] or 0, g["fromShorthand"]))
    return [g for g in per_port if g["labels"]]


def labels_dicts(mech) -> dict | None:
    """Return the Mechanism's input and output labels per port, or None if it has none."""
    try:
        input_dict = mech.parameters.input_labels_dict.get()
    except Exception:
        input_dict = getattr(mech, "input_labels_dict", None)
    try:
        output_dict = mech.parameters.output_labels_dict.get()
    except Exception:
        output_dict = getattr(mech, "output_labels_dict", None)
    try:
        result = {
            "input": _groups(input_dict, list(mech.input_ports)),
            "output": _groups(output_dict, list(mech.output_ports)),
        }
    except Exception:
        return None
    if not result["input"] and not result["output"]:
        return None
    return result
