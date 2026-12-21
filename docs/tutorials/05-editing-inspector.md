# Editing a model in the Inspect tab

How to change a model by selecting parts of it and editing their properties.

> **What you need:** a model loaded (see [Loading a model](01-loading-a-model.md)).
> This walkthrough uses [**Stroop — Basic**](../reference-models/stroop-basic.md).

---

## 1. Select a node

Click a node on the canvas. The **Inspect** tab (in the tabs panel) shows its details:
its **function** and that function's parameters, the **mechanism parameters**,
and its **ports**. A node whose model gives it PsyNeuLink labels
(`params={pnl.INPUT_LABELS_DICT: ...}` or `pnl.OUTPUT_LABELS_DICT`) also shows
**Input labels** and **Output labels**: for each port, the names it accepts in
place of a whole value, such as `red = [1, 0, 0]`.

![The Inspect tab for a selected node, showing its function parameters](assets/inspector/01-inspector-selected.png)

## 2. Edit a parameter

Change a value directly in the Inspect tab — here, the Logistic **gain**. The edit
flows straight into the model: the **Code Editor** updates to match, so the
canvas, the Inspect tab, and the source all stay in sync.

![After editing gain, the code editor reflects the new value](assets/inspector/02-after-edit.png)

The Inspect tab is also where you:

- rename a node: click its name at the top. A node whose name is also its
  Python variable (one put down from the Components panel, like
  `New_TransferMechanism_1`) is renamed in both, everywhere the code uses it;
  the name is checked as you type, and one Undo puts it back,
- set a mechanism's **Size**, its `input_shapes=`, above its ports: a number
  (`3`), or one per input (`[3, 2]`). It is written only when PsyNeuLink can
  build the result; otherwise the code is left as it was and the reason shown,
- rename a port, and add or remove ports. A port can also be renamed on the
  graph: expand its node, then double-click the port's name in the list; Enter
  keeps the new name, Escape puts the old one back, one Undo takes it back,
- swap a node's **function type**,
- give a port a **display name** (the "display name:" field under the port; it is kept beside the model, never in the code), and name the elements of its value,
- add, rename, change and remove a node's PsyNeuLink **labels** (see below).

### Editing labels

In **Input labels** and **Output labels**, ✎ renames a label or changes its
value, ✕ removes it, and **+ Add label** adds one to that port; a node without
labels has **+ Input labels** and **+ Output labels** instead. A value is
checked against the port's shape before anything is written: a port that takes
3 numbers refuses `[0, 1]`. Each change is one Undo step and is written into the
model code as PsyNeuLink writes it, in the form you used:

```python
params={pnl.INPUT_LABELS_DICT: {'red': [1, 0, 0], 'cyan': [0, 1, 1]}}
```

The `{label: value}` shorthand, which PsyNeuLink applies to port 0, stays the
shorthand while only port 0 has labels; labels kept per port keep each port's
key, its name or its number. The model is built again after each change, and a
change after which it wouldn't build is not written. Output labels can be added
on the first output port only, for now: PsyNeuLink fails on output labels given
per port unless each port has exactly two, an upstream bug, so PsyNeuView writes
them as the shorthand until it is fixed.
See [Labels](../labels.md) for what labels are and how runs use them.

---

## What you can expect

- [x] Selecting a node shows its function, parameters, and ports.
- [x] Editing a parameter in the Inspect tab **updates the model source** (the
      Code Editor reflects the change).
- [x] The canvas, Inspect tab, and code stay consistent — one model, three views.
- [x] Renaming a node in the Inspect tab and setting its Size write both into the
      code, and Undo takes the rename back (checked by
      `backend/tests/test_inspector_name_size.py` and
      `frontend/e2e/inspector-name-size.spec.ts`).
- [x] A label added in the Inspect tab is written into the code, reads back the
      same when the model is opened again, and Run takes it (checked by
      `backend/tests/test_labels_writer.py` and
      `frontend/e2e/inspector-edit-pnl-labels.spec.ts`).

---

## Further reading

PsyNeuView visualizes the model; for the underlying concepts and full API, see the PsyNeuLink docs on [Mechanism](https://princetonuniversity.github.io/PsyNeuLink/Mechanism.html) and [Function](https://princetonuniversity.github.io/PsyNeuLink/Function.html) parameters.

## How this tutorial stays accurate

```bash
cd frontend
npm run tutorials:capture
```

**Validated by:** [`frontend/e2e/tutorials/inspector.tutorial.spec.ts`](https://github.com/jonhanke-nam/PsyNeuView/blob/devel/frontend/e2e/tutorials/inspector.tutorial.spec.ts)
**Tracking:** #667 (under the tutorials umbrella #662)
**See also:** [Editing via the code editor](06-editing-code.md), [Live editing](07-live-editing.md)
