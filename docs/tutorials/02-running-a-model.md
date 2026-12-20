# Running a model

How to run a loaded model and read its per-trial output.

> **What you need:** a model already loaded (see
> [Loading a model](01-loading-a-model.md)). This walkthrough uses the
> deterministic reference models [**Stroop — Basic**](../reference-models/stroop-basic.md) and [**Stroop — with LC**](../reference-models/stroop-with-lc.md),
> which run through `Composition.run`.
>
> **Note on EGO:** the EGO model runs via *learning* (`.learn()` under PyTorch),
> a different path the executor doesn't yet drive (#321/#363), so it isn't
> covered here.

---

## 1. Open the Execute tab

With a model loaded, click the **Execute** tab in the tabs panel (run settings, results and stepping). PsyNeuView shows
the **Inputs**, pre-filled with default trials you can edit, an **Execution
mode** menu (how PsyNeuLink runs it, for example Python or PyTorch), and a
**Run** button.

![The Execution tab with the inputs grid and Run button](assets/running/01-run-tab.png)

## 2. (Optional) edit the inputs

Each input is written as an array, the way PsyNeuLink takes it, such as
`[0, 1]`. **Arrange inputs** sets the order: **By trial** (the default) lists
each trial with every input node's array under it; **By node** lists each input
node with its trials, and the node's name stays at the top of the panel while
its trials scroll by. Edit any array to change a value, add or remove trials, or
paste a CSV. The defaults run as-is, so you can skip this step the first time.

### Labels instead of numbers

A node can name whole input values with PsyNeuLink **labels**, set in the model
with `params={pnl.INPUT_LABELS_DICT: {"red": [1, 0, 0], ...}}` (the Inspect tab
lists them under **Input labels**). Each port's field then also takes one of
that port's labels: it suggests them as you type, and shows the value a label
stands for beside the field, `= [1, 0, 0]`. A word that isn't one of the port's
labels, or a label whose value doesn't fit the port, is flagged and Run waits
until it is fixed. Run passes the label itself to PsyNeuLink, as
`Composition.run(inputs={color_input: ["red", ...]})`, and a saved run keeps
it. With the per-element grid on, a labelled port has a label picker before
its boxes; choosing a label fills them, and **numbers** makes them editable.
[Labels](../labels.md) explains labels in one place, with an example model
to try them on: **Stroop With Labels**, under **File ▸ Open ▸ Demo Models → Examples**.

### Trial sets

The **Trial set** selector at the top of the Execute tab lists the trial sets in
the model's code, and **Typed trials (not saved)**. A trial set is any
module-level dict in the shape `Composition.run` takes, `{input_node: [trial,
…]}`, named by its variable, and the Execute tab opens with the first one. The
Bistable Attractor demo, for example, declares the course's `kick` and
`steady_difference`:

```python
kick = {node_attract1: [2] + [0] * 9, node_attract2: [6] + [0] * 9}
```

Changing a trial makes the trials typed trials, no longer the set's. **Set ▾**
beside the selector saves typed trials as a set in the code, makes, copies,
renames and deletes sets (each one Undo), and imports trials from a CSV, YAML
or JSON file or exports a set to one. [Trials and trial
sets](../trials-and-trial-sets.md) has the details and examples.

## 3. Click **Run**

While it runs, the button counts the seconds and, beside it, says which trial
has finished (for example "Trial 3 of 10"). PsyNeuView then shows **Results (N
trials)**, with how long the run took ("ran in 0.6 s (0.1 s in PsyNeuLink)"),
and the finished results. Nothing steps until you ask: **Step through** replays
the run one timestep at a time on the graph (see [Stepping through a
model](04-debugger-stepping.md)).

**Per-trial values** has one card per trial, with how long the trial took (for
example "Trial 1 · 0.04 s"). Each card has two parts: **Inputs given**, and
**Values after this trial, in the order they ran**. A value reads as each port
or element and its number, "red_word 1 · green_word 0"; a long list of numbers
shows its first 12 and **show all**. A colored square on each row is the node's
role, as on the graph, and the key above the cards says which color is which:
input, output, or internal (PsyNeuLink's name for a node that is neither).
**Show change from previous trial** adds each value's change from the trial
before, and **Results table**, below the cards, has the outputs as a table.

**A grid instead of cards.** Settings ▸ Appearance ▸ Run results ▸ **Show
results as** ▸ **Grid** shows one row per trial and one column per node, with
each node's port names under its name and its role color along the top of its
column. Inputs and outputs are columns to begin with; **Columns ▾** adds the
internal nodes. A row's **▸ Trial N** opens that trial's card beneath it. In
Grid, the grid takes the place of the Results table. **Fold values after**, in
the same place, sets how many values show before **show all**.

Below the results are the **Trial-by-trial line charts**, then **Every node,
every step** (every step the scheduler took, for checking it), then **Recent
runs**. A recent run made before a learning says **before learning**: run
again to use the learned weights.

The trial-by-trial charts start with the **Composition Output**, one chart
per output port. Where an output has PsyNeuLink labels, **Answers by trial**
shows each trial's answer, and picking an input as the **Expected answer**
marks each one ✓ or ✗. **Plot nodes** lets you pick nodes, and anything the
model logs itself (such as Botvinick's DECISION ENERGY), to plot each on its
own scale; a node with more than ten elements is drawn as a heatmap. Every
chart's **Export ▾** saves it as PNG, SVG, CSV or YAML, or copies the
PsyNeuLink code that reads the same values.

If you edit the model after a run, a note above the results says they
are from an earlier version of the model, with a **Run again** button.

### Stopping a run, and its time limit

While it runs, **Run** becomes **Stop run** (or press ⌘.), and beside it the
time so far and the limit: "Running… 42.3s of 2 min". A run that goes on for a
couple of seconds also shows a small notice at the bottom right, whichever tab
you are on: what is running, for how long, how far it has got, its limit, and
Stop. Close to the limit it asks whether to **Keep going**; a run nobody answers
for is stopped at the limit (Settings ▸ General ▸ Running models ▸ **Stop a run
after**, 2 minutes unless you change it).

A stopped run keeps the trials that finished. When no node carries anything
from one trial to the next, it offers **Run the rest**, from the first trial
that didn't finish. When one does (an integrator, a memory, a controller), the
rest run on their own would start afresh and give different answers, so it says
why and leaves you to run them all again.

![Per-trial results for the Stroop — Basic model](assets/running/results-stroop-basic-panel.png)

The same flow runs Stroop — with LC:

![Per-trial results for the Stroop — with LC model](assets/running/results-stroop-lc-panel.png)

### Results by output label

A node with PsyNeuLink **output labels**
(`params={pnl.OUTPUT_LABELS_DICT: {"red": [1, 0, 0], ...}}`, listed in the
Inspect tab under **Output labels**) shows the matching label beside each of its
values, in the trial cards and the **Results table**: `1 0 0  red`. The label
is read after each trial with PsyNeuLink's own `get_output_labels`, in the run's
context, so it always belongs to the value beside it. A value that matches no
label shows just its numbers. When two labels stand for the same value, both are
shown, `red / warm`; the first is the one PsyNeuLink reports. Each saved run's
**Export** offers **CSV**, one row per trial and output with a `label` column,
and the JSON and YAML records keep each trial's `labels` beside its output.

### A layer as a grid

A node whose value is four or more numbers can be shown as a **grid** of
shaded cells instead of a list: dark for high, light for low. Above the trial
cards, each such node has **list | grid**; pick **grid**, and every card draws
that node's input and output as a small picture. It is how the Hopfield demo's
25-unit layer reads as a 5 × 5 letter.

- **Shape.** A node with a 2-D shape is drawn in that shape; otherwise a size
  that is a perfect square is drawn square (25 → 5 × 5); otherwise the smallest
  square that holds it, with a short last row. **width** sets how many cells
  across.
- **Shade.** One scale for all the trials, shown beside the toggle. Values of
  0 or more run from 0 (light) to the largest (dark). Values that go negative
  are centred on 0: −1 is light, +1 dark, as a Hopfield letter's pixels are.
- **Hover** a cell for its unit, row, column and value.
- The same choice applies in **Run state** and on the node's value pill while
  you step the trace ([Stepping through a model](04-debugger-stepping.md)), and
  it is saved in the model's layout file, so the node opens as a grid next time.

![The Hopfield layer as a grid: trial 1 is the noisy Z](assets/tour/hopfield-step-6.png)

---

## What you can expect

- [x] Running produces a **Results (N trials)** section with per-trial values.
- [x] A node of four or more values can be shown as a **grid**, and the choice
      is kept with the model (checked by `frontend/e2e/value-grid.spec.ts`).
- [x] For these deterministic models, the output **matches stock PsyNeuLink** —
      i.e. the same numbers you'd get from `Composition.run` directly. This
      numeric guarantee is enforced by the backend equivalence tests
      (#580 / #653), not re-derived here.
- [x] No error banner appears for the supported reference models.
- [x] A run with PsyNeuLink labels gives the same results as the same run in
      numbers (checked by `backend/tests/test_value_labels_run.py` and
      `frontend/e2e/run-learn-pnl-labels.spec.ts`).
- [x] Results show each value's output label, per trial (checked by
      `backend/tests/test_output_labels_results.py` and
      `frontend/e2e/results-pnl-labels.spec.ts`).

> Models with intrinsic randomness (e.g. a noisy DDM) won't be bit-identical
> run-to-run; the deterministic Stroop models are.

---

## Further reading

PsyNeuView visualizes the model; for the underlying concepts and full API, see the PsyNeuLink docs on [Composition execution and `run()`](https://princetonuniversity.github.io/PsyNeuLink/Composition.html).

## How this tutorial stays accurate

The screenshots are captured from the live app by an executable spec that also
asserts the behavior above. Regenerate after any UI change:

```bash
cd frontend
npm run tutorials:capture
```

**Validated by:** [`frontend/e2e/tutorials/running.tutorial.spec.ts`](https://github.com/jonhanke-nam/PsyNeuView/blob/devel/frontend/e2e/tutorials/running.tutorial.spec.ts)
**Reference models:** Stroop — Basic (#396), Stroop — with LC (#399)
**Tracking:** #664 (under the tutorials umbrella #662)
