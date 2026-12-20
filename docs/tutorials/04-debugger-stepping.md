# Stepping through a model with the debugger

How to step through a run and inspect each node's state as execution unfolds.

> **What you need:** a model that runs (see [Running a model](02-running-a-model.md)).
> This walkthrough uses [**Stroop — Basic**](../reference-models/stroop-basic.md).
>
> ⚠️ **Source dependency.** The fine-grained stepping features below — value
> pills, the within-trial **Run state**, and the timestep count within each trial — are driven
> by PsyNeuLink's `_debugger` hook. That hook shipped in **PsyNeuLink 0.19.1.0**,
> so the default PyPI install and current Princeton `devel`/`master` all include
> it (the `jonhanke-dev` fork may carry newer additions). Only builds predating
> 0.19.1.0 lack it. Check **⚙ Settings ▸ About** (or `/api/settings/info`) to see
> your active source and version. On a build *without* the hook, the Run Timestep bar
> still steps **trial-to-trial**, but within-trial values and value pills are
> unavailable and the Run state panel says so.

---

## 1. Run the model

Run the model as usual (Execution tab → **Run**). Once it completes, the
Execution tab shows the finished results. Press **Step through**, above them,
to replay the run (or click a trial's card to start at that trial). A **Run
Timestep** bar appears beneath the canvas, docked to the top of the bottom
panel (or at the foot of the graph when the panel is folded away), so it never
covers a node.

![The Run Timestep bar after a run](assets/debugger/01-trace-bar.png)

## 2. Step through execution

A **timestep** is one pass of PsyNeuLink's scheduler: the nodes that run
together (an execution set). Each trial is a few timesteps. Use the bar to
move through the run:

- **◀** and **▶** step back and forward one timestep. The bar reads
  **Timestep 3 of 20**; click the number to type one to jump to.
- **⏮ Trial** and **Trial ⏭** move to the previous or next trial, at the same
  timestep within it. Beside them the bar reads, for example,
  **Trial 1 of 5 · timestep 3 of 4 in this trial**. _(hook-backed)_
- **▶ Play** steps by itself, at the speed beside it (**1× speed** is a
  timestep every 400 ms). The speed is remembered; it is also in
  **Settings ▸ Appearance ▸ Run Timestep**.
- **Stop stepping** ends it: the step ring, value pills and run counts leave
  the graph.

As you step, the node running now shows a **value pill** under it with its
current output, such as `response_red 0.917 · response_green 0.083`, so you can
watch values propagate through the graph. Hover the pill for the whole value.
Each node also has a run badge, such as **1/5**: how many times it has run so
far, of all its runs. The badges and the pill stay the same size on screen at
any zoom (Settings ▸ Appearance ▸ Run Timestep ▸ Badge and value pill size). The
**Legend** at the corner of the graph explains these marks and the role colors.
The nodes that run at the current step
are highlighted in the selection blue: on the graph they keep their role
outline and get a pale-blue fill with a blue ring, and in the Execution tab the
current trial's card marks their rows in the same blue and dims the rows not
reached yet. A collapsed composition shows the highlight when a node inside it
runs.
With the code editor open, the code of the nodes that run at the step is
marked in the same blue, and scrolled into view; the mark goes when you clear
the trace.

![Node value pills on the canvas while stepping](assets/debugger/02-graph-values.png)

## 3. Inspect the current step in Run state

Open the **Run state** section of the **Execution** tab to see the **current step** in detail — which nodes
are in the active execution set and their values at this point in the run.

![The Run state panel showing the current step](assets/debugger/03-run-state.png)

A node shown as a **grid** in the Run results ([A layer as a grid](02-running-a-model.md#a-layer-as-a-grid))
is a grid here too, and in its value pill on the canvas: each press of ▶
redraws the cells, so you can watch a pattern settle. Run state has the same
**list | grid** toggle under the node's name, and the grid's **width**.

---

## What you can expect

- [x] After a run, the **Run Timestep** bar lets you move through execution.
- [x] **With the `_debugger` hook:** value pills on nodes, trial-by-trial
      stepping with the timestep within each trial, and a live **Run state**
      of the current timestep.
- [x] **Without the hook:** trial-to-trial stepping still works; within-trial
      detail is unavailable and the UI says so (no silent wrong data).

> Always validate stepping against **both** a hook-capable build and a stock
> build, since the available detail differs.

---

## Further reading

PsyNeuView visualizes the model; for the underlying concepts and full API, see the PsyNeuLink docs on the [Scheduler](https://princetonuniversity.github.io/PsyNeuLink/Scheduler.html) and execution [Conditions](https://princetonuniversity.github.io/PsyNeuLink/Condition.html).

## How this tutorial stays accurate

```bash
cd frontend
npm run tutorials:capture
```

This spec asserts the hook-backed view, so it passes only on a hook-capable
build (the doc covers the no-hook fallback in prose).

**Validated by:** [`frontend/e2e/tutorials/debugger.tutorial.spec.ts`](https://github.com/jonhanke-nam/PsyNeuView/blob/devel/frontend/e2e/tutorials/debugger.tutorial.spec.ts)
**Tracking:** #666 (under the tutorials umbrella #662); debugger umbrellas #247 / #355
