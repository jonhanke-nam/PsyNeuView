# Performance baseline

Performance is a requirement. This page records how long PsyNeuView takes to do
the everyday things with each reference model, so that a slowdown shows up as a
changed number rather than as a feeling (#406).

- **The numbers:** [`testing-coverage/perf-baseline.json`](testing-coverage/perf-baseline.json)
  (medians, in milliseconds), and the table below, which the measurement
  rewrites from it.
- **The measurement:** `frontend/e2e/_measure-perf-baseline.spec.ts`, run by
  hand against a production build. It is not in CI.
- **The CI check:** `frontend/e2e/perf-smoke.spec.ts` (@ci), a few key timings
  held to generous budgets.

## What is measured

Each reference model (the same ten the show_graph agreement batch uses) is
measured five times; the table shows the medians. Every time is taken inside
the page with `performance.now()`, starting in the same task as the click, so
Playwright's own round trips are left out. "Settled" means the canvas has not
changed for half a second, no model request is in flight, and the busy wheel is
off; the time reported is the last change before that quiet spell.

| Column | From | To |
|---|---|---|
| Open: first paint | the model's row clicked in File ▸ Open, on an empty canvas | the first frame with its nodes on screen |
| Open: settled | the same click | the graph settled (layout finished, Like show_graph's own request answered) |
| Switch: settled | the same click, with another model showing | its graph settled |
| Run: to results | Run Model, with the model's default inputs | the first trial's card on screen |
| Run again: to results | Run Model a second time (#468; not in the table below until the baseline is next taken in full) | the frame painted after the page has the reply |
| Run: per trial | — | the backend's median time per trial (PsyNeuLink's per-trial hooks; EGO's build has none, so its run time over its trials) |
| Step: frame | each Next step through the trace (15 steps) | the frame painted after it |
| Drag: frame (p95) | — | the gap between frames while the largest node is dragged (median, and the slowest 5 %) |
| Typing: latency (p95) | each key press in the code editor, live preview on | the frame painted after it (median, and the slowest 5 %) |
| Typing: graph updated | the last key press | the graph redrawn from the edit; includes the live preview's 1.5 s wait for typing to pause |
| Fold / unfold | Collapse (then Expand) on a composition frame, in the nested view | the graph settled. Only EGO has a composition to fold |

The app's own load breakdown (its `[perf] load` line: request, build, paint,
and the backend's introspection time) is recorded in the JSON beside these.

## Results

All times in milliseconds unless marked in seconds.

<!-- perf-table:start -->
| Model | Open: first paint | Open: settled | Switch: settled | Run: to results | Run: per trial | Step: frame | Drag: frame (p95) | Typing: latency (p95) | Typing: graph updated | Fold / unfold |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Conflict Monitoring — Stroop (Botvinick et al. 2001) | 1411 | 1428 | 1160 | 1191 | 17 | 12 | 8 (9) | 13 (16) | 2909 | – |
| Stroop — Horse Race (Cohen & Huston 1994) | 1239 | 1254 | 1179 | 1199 | 15 | 13 | 8 (9) | 13 (17) | 2914 | – |
| Stroop — Bidirectional (Cohen & Huston 1994) | 1082 | 1101 | 1100 | 1073 | 14 | 11 | 8 (9) | 14 (17) | 2473 | – |
| EGO — Giallanza et al. 2024 (Study 2) | 3128 | 3206 | 3272 | 3330 | 629 | 13 | 8 (9) | 15 (17) | 5132 | 3564 / 3562 |
| Locus Coeruleus — gain model (Gilzenrat et al.) | 736 | 756 | 785 | 692 | 7 | 10 | 8 (10) | 14 (17) | 2281 | – |
| Stroop — PCTC (Kalanthroff, Davelaar & Usher 2018) | 1153 | 1168 | 1093 | 1093 | 13 | 14 | 8 (10) | 15 (18) | 2668 | – |
| TD Learning / dopamine (Montague, Dayan & Sejnowski 1996) | 636 | 652 | 647 | 682 | 4 | 11 | 8 (9) | 15 (17) | 2087 | – |
| Locus Coeruleus / P300 (Nieuwenhuis et al. 2005) | 675 | 727 | 743 | 751 | 7 | 10 | 8 (10) | 14 (17) | 2278 | – |
| Stroop — Basic | 708 | 730 | 743 | 1219 | 98 | 14 | 8 (9) | 14 (17) | 2151 | – |
| Stroop — with Locus Coeruleus (LC) | 938 | 958 | 965 | 2817 | 356 | 14 | 8 (9) | 14 (17) | 2437 | – |
<!-- perf-table:end -->

**Machine:** see `machine` in the JSON: an Apple M4 Max (14 cores, 36 GB),
macOS, Chromium as Playwright ships it, PsyNeuLink as installed in the
backend's environment. The machine was otherwise quiet (one-minute load
average about 6 on 14 cores, recorded in the JSON); earlier trial runs made
while it was busy came out within about 20 % of these, so treat differences
smaller than that as noise. **CI numbers differ:** GitHub's runners have fewer, slower cores, and
are shared; expect two to four times these.

The first of the five runs comes straight after the test harness restarts the
backend's model worker, so it is often slower; the median sets it aside.
Since #468 the worker keeps what it builds, so the measurement now restarts
the worker before every sample: each sample's open and first run build the
model, as the first time in a session does.

## Running it

```sh
cd frontend
npx vite build
PERF_BASELINE=1 PW_PROD_PORT=<a free port> npx playwright test e2e/_measure-perf-baseline.spec.ts
```

About 15 minutes. Options: `PERF_RUNS=3` (default 3, the committed baseline
used 5), `PERF_MODELS="EGO,Stroop — Basic"` (labels containing these),
`PERF_NO_WRITE=1` (print only, leave the files alone). Each model's raw runs go
to `frontend/test-results/perf-baseline/`. Commit the JSON and this page when a
change is meant to move the numbers, and say why in the pull request.

## The CI check

`perf-smoke.spec.ts` runs with the other @ci specs, in the existing e2e shards,
so it adds no job and no runner start-up: about 40 seconds of one shard (#991).
It measures, once each:

- opening Stroop — Basic, to settled;
- running its default inputs, to the first trial's results;
- stepping its trace (median frame after Next step);
- typing in the code editor (slowest 5 % of key-to-frame times);
- opening EGO, the heaviest model, to settled.

Each is held to the budget in `ciBudgets` in the JSON. The budgets are set at
roughly six times this machine's median, with a floor of 150 ms for frame
times: twice what a CI runner is expected to take, so a doubling fails and
noise does not. The spec prints every measurement (`[perf-smoke]` in the CI
log, and as an annotation on the test), so once a few CI runs have reported,
the budgets can be tightened to about twice CI's own median.

## Reusing what the worker built (#468)

The sandbox worker keeps what it builds, and uses it again only when that
gives exactly what a fresh build would.

- **A run** reuses the model built for the previous run of the same content.
  The worker keeps up to three built models
  (`PSYNEUVIEW_BUILT_MODEL_CACHE`; 0 turns it off).
- **Opening a model** (introspection) keeps its answer, so switching back to
  a model open a moment ago is instant. Up to eight answers are kept
  (`PSYNEUVIEW_INTROSPECT_CACHE`).

**When a kept build is used.** Only when everything that could change the
result is the same, compared by content (a hash), not by name or time: the
model's source, every other file its build read (the user's own modules and
data files), the PsyNeuLink version, the task (Run or Learn), the execution
mode, and for an open the view and options asked for. An edit is a miss, and
the old build for that file is dropped. A PsyNeuLink switch, and any other
worker restart, empties both caches: they live in the worker process that
built them, and nothing leaves it. A user module that changed is imported
again by the rebuild rather than taken from Python's own module cache.

**Each run starts as a fresh build's would.** It gets an execution context
of its own, copied from the values the model had the moment it was built:
results, logs, integrator state and learned weights from earlier runs never
reach it. Values a run wrote outside its own context (EGO's learning writes
into the defaults) are put back first. PsyNeuLink seeds each random
component from a global counter as it is built; a fresh build made now would
draw the next seeds, so the kept build is reseeded with exactly those, and
the counter and the shared generators are left where a fresh build leaves
them.

**When a model is rebuilt instead, as before:**

- its build drew from a shared generator it didn't seed (NumPy's, PyTorch's,
  or Python's own when the model imports `random`): a fresh build would draw
  other numbers;
- its build drew random numbers that reach the state its runs start from, so
  a fresh build with other seeds would start elsewhere. Opening the model
  built it once already, from another place on the seed counter; comparing
  the two states settles it at once. Stroop and Stroop with LC draw noise
  while building but their states match, so they are kept; **Gilzenrat's**
  don't, so it is always rebuilt.

The run and learn replies carry `build`: how long getting the model took and
what the cache did (`hit`, `miss`, `rebuilt`, `not-reusable` with a
`reason`, or `off`).

**The proof** is `backend/tests/test_built_model_identity.py`: for every
reference model, two runs from a kept build and two from fresh builds, with
the seed counter in the same place and moved on, compared bit for bit; and
the same for Learn (a pathway model, a supervised demo and an
AutodiffComposition), where each Learn must start untrained. The only
difference allowed is in the debugger's parameter-setting and
end-of-initialisation snapshots: a Composition's first run makes thousands
while it finishes setting up its parts, and a kept build has already done
that. No part of the page reads those snapshots; the Run panel's count of
dropped parameter-setting snapshots is lower on a kept build's runs, and
accurate for each. The owner accepted this difference (#468).
`backend/tests/test_built_model_cache.py` covers hits,
misses and each kind of change.

<!-- reuse-table:start -->
**Before and after, in the backend** (`PSYNEUVIEW_BUILT_MODEL_CACHE=0` and
`PSYNEUVIEW_INTROSPECT_CACHE=0` for "before"). Medians of three samples, each
a fresh worker process doing what the page asks for: open the model, open
another, open the model again, then Run three times. Milliseconds, on the
machine below while other work was running on it (one-minute load average
14–80 on 14 cores), so treat differences under about 20 % as noise.

| Model | Open | Switch back | Run 1 | Run 2 | Run 2: getting the model |
|---|---:|---:|---:|---:|---:|
| Stroop — Basic, before | 563 | 550 | 792 | 1044 | 621 |
| Stroop — Basic, after | 630 | **1** | 762 | **287** | **25** |
| Stroop — with LC, before | 853 | 746 | 1665 | 1595 | 606 |
| Stroop — with LC, after | 880 | **1** | 1833 | **1007** | **39** |
| EGO, before | 2224 | 2412 | 3377 | 2952 | 2677 |
| EGO, after | 2464 | **2** | 3228 | **376** | **85** |

What remains of a second run is the trials themselves (Stroop with LC's are
slow in PsyNeuLink, item 3 below). The first open and the first run still
build the model; recording what the build did costs 10–60 ms of that.

**Before and after, in the page** (`_measure-perf-baseline.spec.ts`, three
samples each, every sample from a new worker; `PERF_NO_WRITE`, so the
baseline table above is unchanged). Milliseconds; one-minute load average
9–45.

| Model | Open: settled | Switch: settled | Run: to results | Run again: to results | Fold / unfold |
|---|---:|---:|---:|---:|---:|
| Stroop — Basic, before | 645 | 799 | 1132 | 1322 | – |
| Stroop — Basic, after | 673 | **90** | 1225 | **703** | – |
| Stroop — with LC, before | 965 | 936 | 3111 | 2831 | – |
| Stroop — with LC, after | 1038 | **81** | 3058 | **2186** | – |
| EGO, before | 2657 | 2592 | 3932 | 3834 | 3509 / 3270 |
| EGO, after | 2684 | **105** | 4251 | **655** | **101 / 117** |

Folding EGO's EM reloads the model with another view, which the kept
introspection answers too (see item 5 below).

**The first run after an open (#476).** Opening a model builds it, and so
does the page's show_graph request; each of those builds is kept the moment
the model's script has run, under the same key and checks as a run's, and
the first run takes it (`build.cache` is `opened`), put back to its state as
built and reseeded as a fresh build would be. The two builds, from different
places on the seed counter, also settle at once whether a model's
build-time random draws reach its state, so Stroop's first run can use the
open's build too; Gilzenrat's first run still builds. The identity test
covers a first run after an open, against a fresh build, for every
reference model. `PSYNEUVIEW_REUSE_OPEN_BUILD=0` turns just this off.

First run, in the page (same spec and machine, three samples each,
one-minute load average 7–17):

| Model | Run: to results, before | after | Getting the model, before | after |
|---|---:|---:|---:|---:|
| Stroop — Basic | 1203 | **672** | 458 | **19** |
| Stroop — with LC | 3003 | **2285** | 829 | **30** |
| EGO | 3786 | **1148** | 2243 | **66** |

Opening is unchanged (Stroop 680 → 666, LC 854 → 1031, EGO 2488 → 2526; the
spread is the machine). What is left of a first run is its trials.

**Asking for a fresh build (#473).** A load or run request with
`"fresh": true`, or any request with the header `X-PsyNeuView-Fresh: 1`,
makes the worker neither use nor keep anything for it. The page never sends
it; it is for tests and diagnostics. `frontend/e2e/fold-matches-fresh-load.spec.ts`
(@ci) uses it to check that folding and unfolding EGO's EM draws exactly the
same graphs from the kept answers as from fresh builds.
<!-- reuse-table:end -->

## The slowest areas: open questions

Found while taking this baseline. Each needs its own issue and its own
before-and-after measurement; items 1 and 2 have had theirs (#468).

1. **Opening a model is almost all the backend building it.** The backend's
   introspection is 0.6–1.2 s of each open (3 s for EGO), and the browser's
   share (building the graph and painting it) is under 100 ms. *Done in
   #468:* switching back to a model open a moment ago is now instant (see
   above). Still open: what in introspection dominates for EGO's first open.
2. **Every run rebuilds the model first.** *Done in #468* for every run
   after the first (see above), and the run reply now reports the time spent
   getting the model (`build`) apart from the trials (`trial_seconds`).
   Since #476 the first run after an open uses the open's build too.
3. **Some models' trials are slow in PsyNeuLink itself:** Stroop with LC
   about 360 ms a trial, Stroop — Basic about 100 ms, EGO about 630 ms
   (EGO's figure includes its rebuild; its build returns no per-trial times).
   *Question:* would LLVM (compiled) mode, or fewer time steps per trial in
   the integrator-based models, be acceptable defaults for these?
4. **The graph takes 2–5 s to follow an edit.** About 1.5 s of that is the
   live preview deliberately waiting for typing to pause; the rest is the
   preview introspecting the edited model, the same cost as item 1.
   *Question:* is 1.5 s the right wait? #468's cache keeps one answer per
   file, so it doesn't help here: each edit is new content.
5. **Folding EGO's EM took about 3.5 s each way,** because folding reloads
   the model from the backend. Since #468 the reload is answered from the
   kept introspection (about 0.1 s) once each view has been seen. *Suggestion:* fold and unfold on the client
   from the nested model already loaded, without a round trip.
6. **What is fast:** stepping a trace (about 12 ms to the next frame), dragging
   a node (frames every 8–10 ms, no dropped frames), and typing (about 14 ms a
   key, 17 ms at the slowest 5 %, even while the preview works). These hold
   steady across models, so the canvas and the editor are not where the time
   goes today.

Also found (not about speed): opened from the Open menu, EGO shows EM folded
while the view menu reads "Nested (all compositions)", and its Expand button
reloads the model but leaves EM folded. Chosen from the view menu, the EGO
composition's own view expands it as it should. Opened from a path, EGO shows EM open, as
`composition-frame-buttons.spec.ts` expects. The baseline times folding in
the nested view for that reason.

## Start-up (#842)

How long PsyNeuView takes from opening the app to a working window, step by
step, for three kinds of start. `scripts/profile_startup.py` makes the table
from the Mac app's own logs (`~/Library/Logs/PsyNeuView`); run it after a
release's first start:

```bash
python3 scripts/profile_startup.py report   # every recorded start, step by step
python3 scripts/profile_startup.py check    # exit 1, naming the step, when the latest start of a kind is over budget
```

The budgets are in the script (`BUDGETS`); `backend/tests/test_profile_startup.py`
holds its parsing and budgets in CI. CI has no Mac like the owner's, so the
times themselves are checked on a real Mac, not in CI.

### Where the time went (owner's Mac, December 2026)

| Step | First start after an app update | Same, with a PsyNeuLink update | Ordinary start |
|---|---:|---:|---:|
| Set up Python | 1.7–2.9 | 1.7 | – |
| Create the environment | 1.7–2.4 | 1.7 | – |
| Install packages | 12.7 | 11.8 | – |
| Prepare for a fast first start | 5.9–10.2 | 5.9 | – |
| Start the server | 6.8 | 7.0 | 0.5 |
| Install the PsyNeuLink update | 2.8 | **77.9** | 1.8 |
| Load PsyNeuLink | **69.4** | 2.9 | 2.7 |
| **Total** | **107.9** | **109.5** | **5.3** |

**The ~70 s is the first load of each native library in a new environment.**
Every slow start on record was the first after an app update, which builds a
new environment. The Mac's security software checks each native library
(`.so`, `.dylib`: torch, scipy, pandas, llvmlite…) the first time it is
loaded from a new file, one file at a time. Whichever step first imports
PsyNeuLink pays it: the update's import check when an update is ready,
"Load PsyNeuLink" otherwise. `profile_startup.py first-import` reproduces it
in a scratch copy:

| Experiment | First `import psyneulink` | CPU in the process |
|---|---:|---:|
| Fresh copy of the environment (what uv makes: same bytes, new files) | 66.8 s (up to 145 s while the machine was busy) | 4.2 s |
| The same copy, second import | 2.7 s | 2.5 s |
| After reading every native library once | 57.7 s | |
| After loading them in 8 processes at once | the parallel load took 61 s | |
| Compiling all of PsyNeuLink's bytecode on import | +1.4 s | |

Of the first import, 128 native extension modules took 60.4 s and every
Python module together 5.8 s. Bytecode is not the cost, and doing the work in
parallel or earlier only moves the wait.
