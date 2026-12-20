# Scheduling: when each node runs

A node's **condition** says when it runs. This tutorial reads one, sees it in
a run, adds one with the form, and breaks a model on purpose to see the red
sign that says it can never finish, and the fix it offers. It is also a guided
walkthrough: **Help ▾ ▸ Tutorials ▸ Scheduling: when each node runs**, or
`?tour=scheduling`.

> **What you need:** nothing beyond a working build. It opens the bundled demo
> **Scheduling Basics**: three nodes in a line, `stimulus → evidence →
> response`, where `evidence` has the condition
> `pnl.EveryNCalls(stimulus, 2)`.
>
> **Tracking:** #770. All of the schedule is described in
> [The schedule in PsyNeuView](../scheduler-ui.md).

---

## 1. Read a condition

Open **Scheduling Basics**, under **File ▸ Open ▸ Demo Models** (shown while
the walkthrough runs; otherwise tick **show** for Demo Models in ⚙ Settings ▸
Open menu). Select `evidence`. A
clock on the node says it has a condition. The Inspect tab's **Scheduling**
section, further down, says it in words: *Runs each time stimulus has run 2
more times*, with PsyNeuLink's own `pnl.EveryNCalls(stimulus, 2)` beneath.

## 2. See it in a run

Run the model (the **Execute** tab, **Run**). In each trial `stimulus` runs
twice, then `evidence`, then `response`: the counts on the nodes say so. A trial ends once every node
has run.

## 3. A node with no condition

Select `response` and open the **Inspect** tab. It has no condition, so it runs
when what it receives is ready, which is after `evidence`.

## 4. Add a condition

Press **+ Add a condition**. The form reads as a sentence, *response runs
after evidence has run 1 time*, and each part is a choice: the kind of
condition, the node, the number. Press **Add**. One line goes into the code:

```python
comp.scheduler.add_condition(response, pnl.AfterNCalls(evidence, 1))
```

This one changes nothing, since `response` already ran after `evidence`.
**Undo** takes it back. A condition can also be dragged from the Components
panel's **Conditions** onto the node that waits.

## 5. A model that can never finish

In the code, change `pnl.EveryNCalls(stimulus, 2)` to `pnl.Never()`. Now
`evidence` never runs, so neither does `response`, and a trial waits for them
forever. Both nodes get a red sign, and the Scheduling section says why:
*evidence is set never to run*, so the model can never finish. PsyNeuView
won't run it, rather than let it spin until the pass limit.

## 6. Take the fix

The sign offers fixes. Press **Remove the condition**: the line goes from the
code, the red signs go, and the model runs again, each node once a trial.

---

## Checked by

`frontend/e2e/tutorials/scheduling.tutorial.spec.ts` walks the walkthrough in
the app and checks what each step says. What it says about the model (the
order in a trial, the condition the form starts with, and that `Never` can
never finish) is pinned in `backend/tests/test_demo_scheduling_basics.py`.
