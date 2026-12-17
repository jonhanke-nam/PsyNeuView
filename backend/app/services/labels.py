"""Read and write a model's element-names file (#361, #459).

The file is ``<model>.elements.yaml``; before #459 it was
``<model>.labels.yaml``, and that name is still read, for good. PsyNeuLink's
labels (``input_labels_dict`` / ``output_labels_dict``) name whole port
values and own the word "labels"; this file names the *elements* of a value.

Format:

    # model.elements.yaml — names for the elements of vectors.
    #
    # Top-level keys are node names. Each node optionally has:
    #   - a bare `element_names: [...]` shorthand (applies to the default
    #     input AND output port — common case for shape-preserving
    #     mechanisms like TransferMechanism)
    #   - explicit `input_ports` / `output_ports` mappings for finer control
    #   - `value_element_names: [...]` naming the node value's rows (#564;
    #     the old key `value_labels` is still read).

    word_hidden:
      element_names: [red_word, green_word]

    output:
      output_ports:
        OutputPort-0:
          element_names: [response_red, response_green]

This module is Layer 3 of the three-layer element-name plan (#356). It does
not affect PsyNeuLink execution; PsyNeuView reads it only at render time, and
the resolver in the frontend merges these names over any model-intrinsic
ones (Layer 1 — future PsyNeuLink API) when both are present.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from app.services.sidecar_index import settings_path
from app.services.sidecar_placement import ensure_parent


def labels_path(model_path: str, variant: str | None = None) -> Path:
    """Return the element-names file for ``model_path`` (#459).

    ``foo/bar.py`` → ``foo/bar.elements.yaml``, or the old
    ``foo/bar.labels.yaml`` when only that one exists, so an existing file is
    read and written where it is. A model may also carry named variants
    ``foo/bar.<name>.elements.yaml`` (#479); ``None``/``"Default"`` is the
    unsuffixed file.

    Resolved through :mod:`sidecar_placement` alongside the layout sidecar:
    lateral next to the ``.py`` when a lateral file exists, else the hidden
    ``.psyneuview/`` dot-folder (#927), and redirected out of tree for a managed
    clone so it can't dirty the clone's git working tree (#349, #478).
    """
    return settings_path(model_path, variant)


def load_labels(model_path: str, variant: str | None = None) -> dict[str, Any] | None:
    """Load the sidecar labels file if it exists, else ``None``.

    Returns the parsed YAML structure as-is — the frontend resolver does
    all the lookup / normalization work. Malformed YAML returns ``None``
    rather than raising; a broken sidecar should never break model load.
    """
    path = labels_path(model_path, variant)
    if not path.exists():
        return None
    try:
        data = yaml.safe_load(path.read_text())
    except (yaml.YAMLError, OSError):
        return None
    if not isinstance(data, dict):
        return None
    return data


def save_labels(
    model_path: str, labels: dict[str, Any], variant: str | None = None
) -> None:
    """Write the sidecar labels file for ``model_path`` (#404).

    Writes the supplied dict as YAML next to the .py model file. Creates
    the file if it doesn't exist; overwrites if it does. The caller is
    responsible for the full structure — this is not a merge.

    Empty dict deletes the file so it doesn't sit around as an empty
    sidecar polluting the project directory.
    """
    path = labels_path(model_path, variant)
    if not labels:
        if path.exists():
            path.unlink()
        return
    path = ensure_parent(path)
    old = path.read_text() if path.exists() else ""
    path.write_text(_as_yaml(labels, _header(old)))


class _Dumper(yaml.SafeDumper):
    """Lists of names on one line, ``[red_ink, green_ink]``, as people write them (#827)."""


def _represent_list(dumper: yaml.SafeDumper, data: list) -> yaml.Node:
    flat = all(isinstance(x, (str, int, float, bool)) or x is None for x in data)
    return dumper.represent_sequence("tag:yaml.org,2002:seq", data, flow_style=flat)


_Dumper.add_representer(list, _represent_list)


def _header(text: str) -> str:
    """The comments a file starts with, and the blank lines after them: kept
    when PsyNeuView writes the file again (#827)."""
    kept: list[str] = []
    for line in text.splitlines(keepends=True):
        if line.strip() and not line.lstrip().startswith("#"):
            break
        kept.append(line)
    return "".join(kept) if any(line.strip() for line in kept) else ""


def _as_yaml(labels: dict[str, Any], header: str = "") -> str:
    """The file's text: its header, then each node's block, a blank line apart.
    ``sort_keys=False`` keeps the nodes in the order given, so a change to one
    node's names changes only its lines."""
    blocks = [
        yaml.dump({name: entry}, Dumper=_Dumper, sort_keys=False, default_flow_style=False,
                  allow_unicode=True, width=10_000)
        for name, entry in labels.items()
    ]
    return header + "\n".join(blocks)
