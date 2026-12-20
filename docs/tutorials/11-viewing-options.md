# Viewing options & the Nested (all compositions) view

How to control what the graph shows — layout, nesting, and the Nested (all compositions) view.

> **What you need:** a model loaded. This walkthrough uses [**EGO**](../reference-models/ego.md), which has a
> nested **EM** composition.

---

## Layout and display controls

The graph toolbar controls how the model is drawn:

- **[Automatic ▾ | Custom ▾]**, the layout switch. "Layout" means where the
  nodes are. Click **Automatic** or **Custom** to switch; the ▾ beside each
  opens its menu.
  - **Automatic ▾** picks the automatic style for this model: **Standard**
    (the arrangement PsyNeuLink's `show_graph()` draws, the default) or
    **Layered**, and Layered's **Direction**. The button says "Automatic"
    in the default style and "Automatic: Layered" otherwise. The default for
    every model is in Settings ▸ Appearance. (Radial and Force are developer
    styles, listed in Developer mode.)
  - **Custom** is your own node positions, kept as you move nodes; switch to
    Automatic and back without losing them. **Custom ▾** lists a model's
    custom layouts once it has two, makes a **New custom layout…** (the
    first time, you name both: the one you had starts as "Original"), and
    renames or deletes them. It also holds **Rearrange from the automatic
    style…**, **Flip up–down**, **Flip left–right** and **Tidy inputs and
    outputs**; each asks first, and Undo puts the nodes back.
  - Bending an arrow, or dragging one of its ends, shapes that arrow only:
    in Automatic it switches to Custom where it stands, and no node moves.
    The arrow's shape is saved with the layout, and Undo takes it back.
- **Show ▾** — what the graph shows: the controller, learning, interface
  nodes (CIMs) and inactive lines. Each rebuilds the graph.
- **Nodes ▾** — names, type and role tags (with **Full type names** under
  them), color by role, dimensions, run order, ports, and expand or collapse
  all. By default a node shows just its name, as `show_graph()` draws it,
  with its role in the outline color; **Type and role tags** adds each
  node's tags and its function (for example `f: Logistic`).
- **Lines ▾** — the line style (Angled, Step, Smooth), direction arrows with
  their size and placement, line names, spreading shared lines and the gap
  between them. The dashed scheduling arrows, the line width and the gap
  between lines and nodes are in Settings ▸ Appearance; the menu links there.
- **Colors ▾** — the color for each kind of node and line (pick, then
  **Apply**; **Reset** goes back to show_graph's colors).

Each menu stays open while you change several things; Escape, a click
outside, its button or its × closes it. Every choice is remembered the next
time PsyNeuView opens.
- The **view selector** (the composition dropdown) — switch between one
  composition's own view (the outermost shows the whole model, with nested
  compositions folded) and the **Nested (all compositions)** view (below).

## Which panels show

**View ▸ Panels** shows or hides the graph, the code editor and the
Inspector panel, and opens or folds the Components panel, and each has its own
key (⌘1 to ⌘4). Below them in the same submenu, an arrangement sets several at
once: Graph only, Code + Graph, Graph + Inspector, or Everything. The Components panel is never hidden: folded, it is the icon strip, and
the arrow tab on its right edge (or ⌘4, or View ▸ Panels ▸ Components panel (open)) opens it again. One of the graph, the
code editor and the Inspector panel normally stays on screen; a notice says so
if you try to hide the last one.

Every panel opens next time as you left it, the Components panel included,
open or folded. **View ▸ Panels ▸ Reset panels** (also a button in Settings ▸
Appearance ▸ Panels) puts them all back as on a new install: the graph alone
at the default sizes, and the Components panel as **How the panel starts**
says. A notice says what was reset, with an Undo.

To be able to clear the window, turn on **Allow a blank screen** in Settings ▸
Appearance ▸ Panels. Then the last panel goes too: the toolbar stays, and a
short hint says how to bring a panel back. Opening a model on a blank screen
brings the graph with it, or whichever panels you tick under **Panels to open
when a model loads on a blank screen**, just below that setting. The Components
panel shows inside the graph, so tick the graph along with it. With any panel
showing, opening a model leaves your layout alone.

Turn the setting off while the screen is blank and the graph comes back. A
guided walkthrough shows every panel while it runs and goes back to your blank
screen when it ends.

## Nested vs. flat

By default a nested composition is drawn as a container you can drill into — here
**EM** is a single composition node.

![EGO with EM as a nested composition](assets/viewing/01-nested.png)

In the **view selector**, choose **Nested (all compositions)** to inline every
nested composition into one graph, each one drawn as a frame round its own
nodes. EM's internals
(e.g. `RETRIEVE`, `STORE`, `MATCH`, `QUERY`) become top-level nodes, so you can
see the whole computation at once.

![EGO in Nested (all compositions): EM's internals inlined into one graph](assets/viewing/02-flat.png)

Pick a composition from the selector again to return to that composition's own
view, where EM is one node. When a node has been inlined from a nested
composition, the Inspector shows its
**provenance** (which composition it came from).

---

## What you can expect

- [x] The layout is **Automatic** or your **Custom** arrangement, with
      styles, direction, flips and Rearrange, all undoable.
- [x] Show ▾, Nodes ▾, Lines ▾ and Colors ▾ show or hide roles, names,
      ports, arrows and more, and stay open while you change several.
- [x] **Nested (all compositions)** inlines nested compositions into one graph;
      picking a composition goes back to its own view.
- [x] Inlined nodes carry **provenance** back to their source composition.
- [x] With **Allow a blank screen** on, every panel can be hidden and a model
      you open brings the panels you chose, the graph by default.

> Nested (all compositions) is especially useful for learning models like EGO, where the
> interesting computation lives inside a nested composition.

---

## Further reading

PsyNeuLink's own drawing of the model, for checking PsyNeuView's graph
against it, is a developer's setting: with **Settings ▸ Developer ▸ Show
PsyNeuLink's show_graph tab** on, it is the bottom panel's last tab,
**show_graph** (#856). It is off for a new install, and kept on for people who had the tab before.

PsyNeuView visualizes the model; for the underlying concepts and full API, see the PsyNeuLink docs on [`Composition.show_graph`](https://princetonuniversity.github.io/PsyNeuLink/Composition.html) and [AutodiffComposition](https://princetonuniversity.github.io/PsyNeuLink/AutodiffComposition.html) (the PyTorch view).

## How this tutorial stays accurate

```bash
cd frontend
npm run tutorials:capture
```

**Validated by:** [`frontend/e2e/tutorials/viewing.tutorial.spec.ts`](https://github.com/jonhanke-nam/PsyNeuView/blob/devel/frontend/e2e/tutorials/viewing.tutorial.spec.ts)
**Tracking:** #688 (under the tutorials umbrella #662); Nested (all compositions) view #216 / #230
