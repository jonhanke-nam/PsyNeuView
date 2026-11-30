"""Read a run's results by PsyNeuLink output label (#459, step 3).

A Mechanism with ``params={pnl.OUTPUT_LABELS_DICT: {...}}`` names whole
output-port values: ``{"red": [1, 0, 0]}``. After each trial this asks
PsyNeuLink which label the port's value matches, with
``node.get_output_labels(context=comp)``. The study for #459 found that the
other readers (``labeled_output_values``, ``get_results_by_nodes(use_labels=
True)`` and show_graph's ``LABELS``) read the default context and so report
the initial value, not the run's, which would show the wrong label.

PsyNeuLink returns only the first label defined for a value. When several
labels stand for the same value, the others are listed after it, matched the
way PsyNeuLink matches (``np.allclose``), so the Run panel can show them all.

Compiled execution modes run the trial loop outside Python and never call
``call_after_trial``. Then each result vector is matched against its source
port's labels the same way, from ``comp.results``, so the labels still follow
the numbers they sit beside.

Two fields come back:

* each trial result gets ``labels``: one list per output vector (in
  ``outputNames`` order) of the labels its value matches, ``[]`` for none;
* ``nodeOutputLabels``: ``{node name: [per trial: [per output port: [labels]]]}``
  for the per-trial cards, which show every node, not just the outputs.

Neither is added when no node in the run has output labels.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from app.services.value_labels import _groups


def _labels_dict(node) -> dict:
    try:
        found = node.parameters.output_labels_dict.get()
    except Exception:
        found = getattr(node, "output_labels_dict", None)
    return found if isinstance(found, dict) else {}


def _port_label_lists(node) -> dict[int, list[dict]]:
    """``{output port index: [{"label", "value"}, ...]}`` for a node's output labels."""
    try:
        groups = _groups(_labels_dict(node), list(node.output_ports))
    except Exception:
        return {}
    return {g["portIndex"]: g["labels"] for g in groups if g["portIndex"] is not None}


def _close(a: Any, b: Any) -> bool:
    try:
        return bool(np.allclose(np.asarray(a, dtype=float), np.asarray(b, dtype=float)))
    except Exception:
        return False


def _matches(value: Any, entries: list[dict], first: str | None = None) -> list[str]:
    """Every label in ``entries`` whose value matches ``value``, PsyNeuLink's own first."""
    found = [first] if first else []
    for entry in entries:
        label = entry["label"]
        if label in found or entry.get("value") is None:
            continue
        if _close(entry["value"], value):
            found.append(label)
    return found


def _output_sources(comp) -> list[tuple[Any, int] | None]:
    """For each output vector of ``comp``, its source node and output-port index."""
    sources: list[tuple[Any, int] | None] = []
    try:
        cim = comp.output_CIM
        ports = list(cim.output_ports)
    except Exception:
        return sources
    for port in ports:
        try:
            src_port, src_node, _src_comp = cim._get_source_info_from_output_CIM(port)
            sources.append((src_node, list(src_node.output_ports).index(src_port)))
        except Exception:
            sources.append(None)
    return sources


class OutputLabelRecorder:
    """Records each labelled node's output labels after every trial of a run."""

    def __init__(self, comp, nodes: list):
        self.comp = comp
        self.nodes = nodes
        self.port_labels = {id(n): _port_label_lists(n) for n in nodes}
        self.trials: list[dict[str, list[list[str]]]] = []

    def node_labels(self, node) -> list[list[str]]:
        """The labels each of ``node``'s output ports matches now, in this run."""
        per_port = self.port_labels.get(id(node), {})
        try:
            first = node.get_output_labels(context=self.comp)
            values = node.get_output_values(self.comp)
        except Exception:
            return [[] for _ in node.output_ports]
        out = []
        for i, value in enumerate(values):
            label = first[i] if i < len(first) and isinstance(first[i], str) else None
            out.append(_matches(value, per_port.get(i, []), label) if (label or per_port.get(i)) else [])
        return out

    def after_trial(self) -> None:
        try:
            self.trials.append({n.name: self.node_labels(n) for n in self.nodes})
        except Exception:
            pass  # labels are a reading aid; they must never fail a run


def _labelled_nodes(comp) -> list:
    """Top-level nodes with output labels, plus labelled sources of output vectors."""
    nodes = []
    seen = set()
    candidates = list(getattr(comp, "nodes", []) or [])
    candidates += [s[0] for s in _output_sources(comp) if s is not None]
    for node in candidates:
        if id(node) in seen or not hasattr(node, "output_ports"):
            continue
        seen.add(id(node))
        if _labels_dict(node):
            nodes.append(node)
    return nodes


def watch_output_labels(comp, run_kwargs: dict) -> OutputLabelRecorder | None:
    """Add a ``call_after_trial`` to ``run_kwargs`` that records output labels.

    Chains any callback already there. Returns None, changing nothing, when no
    node of the run has output labels.
    """
    try:
        nodes = _labelled_nodes(comp)
    except Exception:
        return None
    if not nodes:
        return None
    from psyneulink.core.globals.utilities import call_with_pruned_args

    recorder = OutputLabelRecorder(comp, nodes)
    after = run_kwargs.get("call_after_trial")

    def _after(context=None):
        recorder.after_trial()
        if after is not None:
            call_with_pruned_args(after, context=context)

    run_kwargs["call_after_trial"] = _after
    return recorder


def attach_output_labels(comp, trial_results: list[dict], recorder: OutputLabelRecorder | None,
                         raw_results: list | None = None) -> dict:
    """Add ``labels`` to each trial result; return the extra response fields.

    ``raw_results`` are the rows of ``comp.results`` behind ``trial_results``,
    used when the per-trial hook didn't run (compiled modes, or a run made
    without a recorder).
    """
    try:
        sources = _output_sources(comp)
        if recorder is None:
            nodes = _labelled_nodes(comp)
            if not nodes:
                return {}
            recorder = OutputLabelRecorder(comp, nodes)
        if not recorder.nodes:
            return {}
        recorded = len(recorder.trials) == len(trial_results)
        if raw_results is None:
            raw_results = list(comp.results)[-len(trial_results):] if trial_results else []
        for t, result in enumerate(trial_results):
            row = raw_results[t] if t < len(raw_results) else []
            labels = []
            for i, source in enumerate(sources):
                if source is None or id(source[0]) not in recorder.port_labels:
                    labels.append([])
                    continue
                node, port = source
                if recorded:
                    per_port = recorder.trials[t].get(node.name, [])
                    labels.append(list(per_port[port]) if port < len(per_port) else [])
                else:
                    entries = recorder.port_labels[id(node)].get(port, [])
                    value = row[i] if i < len(row) else None
                    labels.append(_matches(value, entries) if value is not None else [])
            result["labels"] = labels
        if not recorded:
            return {}
        return {
            "nodeOutputLabels": {
                n.name: [trial.get(n.name, []) for trial in recorder.trials] for n in recorder.nodes
            }
        }
    except Exception:
        return {}
