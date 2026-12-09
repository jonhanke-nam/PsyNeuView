# What each view is computed from

The dependency map behind "nothing left out of sync"
([#674](https://github.com/jonhanke-nam/PsyNeuView/issues/674)), in the spirit
of marimo: every derived view knows what it was computed from. When one of
those inputs changes, the view either **recomputes** (when that is cheap and
safe) or is **marked out of date**: its old values stay on screen, dimmed, with
a short note saying what changed and one action to bring it up to date.
**Undo** back to the state it was computed from makes it current again.

The principle itself is in [`docs/design-principles.md`](../design-principles.md),
section 1.

## The inputs

Each input has a **version**: a short hash, or a name.

| Input | Version | Kept by |
|---|---|---|
| **code**: the model's source | hash of the source text (`cachedSourceHash`, hashed after edits pause) | the model store |
| **composition**: the one chosen in a file with several | its name | the model store |
| **inputs**: the trial set the Run panel sends | hash of the inputs as sent (numbers or labels) | the Run panel publishes it |
| **runSettings**: execution mode, number of trials | hash of both | the Run panel publishes it |
| **learnSettings**: the Learn panel's inputs, targets, epochs, learning rate, mode | hash of all of them | the Learn panel publishes it |
| **viewOptions**: show_graph's options, Learning and Controller shown | hash of the options | the show_graph panel |

Layout, fold or expand, zoom and moving nodes are **not** inputs to anything
here: they never make a view out of date.

## The mechanism

One mechanism, in `frontend/src/stores/computedFrom.ts`:

- A derived view stores a **computed-from record** when it is computed: the
  version of each input it depends on.
- **One check**, `changedInputs(record, now)`, returns the inputs whose
  versions differ. Empty means current. An input unknown on either side (an
  older saved run) never counts as changed.
- **One look**, `OutOfDateNote` and the `pnv-out-of-date` class (or
  `STALE_STYLE`): the old values dimmed to 0.45, and a warning-tinted note,
  "Out of date: the inputs changed since this run. **Run again**". Nothing
  animates, so Reduce motion needs nothing extra.

It builds on the run-results staleness of
[#337](https://github.com/jonhanke-nam/PsyNeuView/issues/337) and
[#342](https://github.com/jonhanke-nam/PsyNeuView/issues/342), which tagged
each run with the hash of its source: that hash is now the `code` entry of the
run's record, and older results that carry only it still work.

## The map

What each view depends on (✓), and what it does when one of them changes.
Every row uses the mechanism, except trained-weights status, which arrives
with #672.

| View | code | composition | inputs | runSettings | learnSettings | viewOptions | On change |
|---|---|---|---|---|---|---|---|
| Run results: trial cards, Results table, line charts | ✓ | ✓ | ✓ | ✓ | | | Marked out of date, **Run again** |
| Run State | ✓ | ✓ | ✓ | ✓ | | | Marked out of date, **Run again** |
| Trace bar (stepping) | ✓ | ✓ | ✓ | ✓ | | | Stays, dimmed, with the note; stepping still works |
| Value pills and run badges on the graph | ✓ | ✓ | ✓ | ✓ | | | Dimmed, "out of date" on hover |
| Inspector's Trajectory card | ✓ | ✓ | ✓ | ✓ | | | Dimmed, "out of date" on hover |
| Learn results and the loss chart | ✓ | ✓ | | | ✓ | | Marked out of date, **Learn again** |
| Trained-weights status ([#672](https://github.com/jonhanke-nam/PsyNeuView/issues/672)) | ✓ | ✓ | | | ✓ | | Marked out of date (when #672 lands) |
| show_graph picture | ✓ | ✓ | | | | ✓ | Recomputed while the tab is showing; otherwise marked out of date and redrawn on opening |
| Inspector's shown parameter values | ✓ | | | | | | Recomputed: read from the rebuilt model |
| Validation and diagnostics (load messages, gap warnings) | ✓ | | | | | | Recomputed on every rebuild |
| Recent runs: "matches the open file" | ✓ | | | | | | Recomputed after edits pause |
| Labels and element names on results | names and labels only | | | | | | Recomputed: resolved at draw time from the current labels |

Trial sets ([#673](https://github.com/jonhanke-nam/PsyNeuView/issues/673)) are
an input, not a view: choosing or editing one changes the **inputs** version,
so everything computed from the old set is marked out of date.

## Adding a view

1. Decide what it is computed from, using the inputs above. Add a row here.
2. When it is computed, store a record: `{ code, composition, ... }`.
3. Check it with `changedInputs(record, now)`; never write a second check.
4. Cheap and safe to redo? Recompute. Otherwise show `OutOfDateNote` and dim
   the old values with the `pnv-out-of-date` class.
5. Add an e2e that changes each input after computing the view, checks the
   view is marked (or recomputed), and that Undo makes it current.

## Tests

- `frontend/src/stores/computedFrom.test.ts`: the check itself.
- `frontend/src/stores/runStaleness.test.ts`: run results against each input.
- `frontend/e2e/out-of-sync.spec.ts`: one e2e per run edge (inputs, trial set,
  run settings), and "Run again" from the note.
- `frontend/e2e/out-of-sync-views.spec.ts`: Learn results (learning settings,
  code) and show_graph pictures (redrawn on an edit, marked while hidden).
- Recomputed views keep their own specs: `run-followups.spec.ts` (Recent runs'
  "matches the open file"), `element-names-survive-label-edit.spec.ts` and
  `results-pnl-labels.spec.ts` (names and labels),
  `diagnostics-load-messages.spec.ts` (validation and diagnostics).
- `frontend/e2e/stale-run-results.spec.ts`: code edits and Undo (#337, #366).
