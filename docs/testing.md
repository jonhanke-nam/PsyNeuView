# Testing & CI

How PsyNeuView is tested — what suites exist, what each validates, what runs in
CI, and how to run them locally. Keep this current when a suite or workflow is
added or changed (call it out in the PR, like the [catches ledger](ci/catches.md)).

For what the tests cover, feature by feature, with coverage numbers, the
show_graph agreement scores and the known gaps, see
[What's tested](testing-coverage.md). That page is built by
`scripts/test_map.py` from the test files every time the docs site is built,
and is not committed (#380), so no pull request has to update it. To read it
without the site, run `python3 scripts/test_map.py` (it writes
`build/test-map/`), or download the `whats-tested-<run id>` artifact from a
Frontend workflow run.

## Test suites

| Suite | Location | What it validates | How |
| --- | --- | --- | --- |
| **Backend pytest** | `backend/tests/` (~57 files, ~695 tests) | Backend behavior end-to-end: introspector, executor, MDF round-trips, file/sidecar handling, debugger snapshots, and **reference-model equivalence**; one source guard reaches into the frontend (`test_show_graph_palette.py`: the INPUT and OUTPUT role colours in `palette.css` are show_graph's, read from PsyNeuLink and resolved as Graphviz draws them, #190). The 3.13 job also runs `test_assistant_runner_guard.py` again with `PSYNEUVIEW_WORKER_ISOLATION=pool`, so both ways of giving a task a fresh process (the fork server and the worker pool, #187) are tested | In-process Python assertions against PsyNeuLink |
| **Tutorials (e2e)** | `frontend/e2e/tutorials/*.tutorial.spec.ts` | The user-facing workflows in the [tutorials](tutorials/README.md) | Drives the real app in headless Chromium, asserts the workflow, and regenerates the doc screenshots |
| **Broader e2e** | `frontend/e2e/*.spec.ts` | App smoke + feature surfaces, incl. the **reference-model runnability gate** (`reference-models-runnable.spec.ts`): loads + runs *every* bundled reference model and fails on a white screen / uncaught error | Same Playwright engine as tutorials |
| **Performance** | `frontend/e2e/_measure-perf-baseline.spec.ts` (local), `frontend/e2e/perf-smoke.spec.ts` (@ci) | How long opening, switching, running, stepping, dragging, typing and folding take for each reference model; CI holds a few key timings to generous budgets | Same Playwright engine; see [performance.md](performance.md) |
| **Typecheck** | `frontend` (`tsc -b`) | TypeScript type correctness | Compile-time; no runtime |
| **Frontend unit tests** | `frontend/src/**/*.test.ts` (vitest) | Pure logic (stores, utils, shortcuts), plus two source guards: the settings inventory (`settingsInventory.test.ts`, one control per setting) the dialog inventory (`dialogInventory.test.ts`, every overlay uses the shared `useDismiss`/`DialogHeader` and is listed in [dialog-inventory.md](dialog-inventory.md)) the CI e2e set (`ciSpecs.test.ts`: every browser spec is tagged `@ci` or has a `Not in CI:` line in its header saying why) and the style conventions (`styleConventions.test.ts`: no file writes a colour by hand, bar the listed exceptions, and buttons keep to the `Button` kinds, per [ui-style-conventions.md](ui-style-conventions.md); the same workflow runs `node scripts/style-report.mjs --check`) | Node; no browser. The dialogs' behaviour in a browser is `e2e/dialog-sweep.spec.ts`; their computed styles, `e2e/style-conventions.spec.ts`; the heights of the swept areas' buttons and rows against their pre-sweep sizes, `e2e/style-sizes.spec.ts` |

### Reference-model equivalence (the "does PsyNeuView match PsyNeuLink?" check)

A subset of the backend suite asserts that **PsyNeuView's executor produces the
same output as stock PsyNeuLink** for our reference models —
`test_stroop_basic_reference_equivalence.py`, `test_stroop_lc_reference_equivalence.py`
(`test_executor_matches_stock_baseline`: executor output `np.allclose` a direct
`Composition.run`), and `test_ego_reference_equivalence.py` (EGO validated as a
standalone script, pending the executor learning path). These are unified into
one parametrized matrix in `test_reference_equivalence_matrix.py` (#653) —
every model under `backend/reference_models/` has a row (a guard test fails when
one is added without), each run from the same PsyNeuLink seed on both sides so
stochastic models (GilzenratModel) compare exactly; MontagueDayanSejnowski96,
which exists to learn, is also trained both ways (the Learn path vs
`Composition.learn`). EGO's execute-path row is skipped until the executor
learning gap (#363) closes. EGO's `.learn()` tests are
currently `xfail`, blocked on the upstream **PsyNeuLink#30** bug (standalone
repro in `upstream_repros/psyneulink-30-em-pytorch-learn/`; watcher #793).

### show_graph is the gold standard (colours, shapes and projections)

PsyNeuLink's `show_graph()` decides how a node and a projection look;
PsyNeuView matches it, and CI holds it to that:

- **Colours:** `backend/tests/test_show_graph_palette.py` (pytest). The role
  colours in `palette.css` are show_graph's, read from PsyNeuLink and resolved
  as Graphviz draws them (#190), and so are the control, controller and
  learning projection colours (#425).
- **Colours, projections, self-loops and line weight:**
  `frontend/e2e/show-graph-edges.spec.ts` (`@ci`, about a minute). Opens every
  reference model, and Gilzenrat from PsyNeuLink's Library, in every view but
  the PyTorch one, asks show_graph for its own description, and checks the
  canvas as drawn: each node's outline colour is show_graph's (a control
  mechanism node, such as Gilzenrat's LC, in show_graph's control blue); each
  projection ends as show_graph's does (a box for a control projection, an
  arrow otherwise), solid where show_graph's is, in show_graph's colour
  exactly (X11 values); every self-loop show_graph draws is
  there, with two attachment points, and a click selects it; and an ordinary
  line's weight against an input or output node's outline is show_graph's
  1 pt against 3 pt, within 0.08 (#425). On a mismatch it attaches a table
  (`show-graph-edge-mismatches.md`). The backend side, that self-loops, the
  CONTROL role and show_graph's edges reach the page, is
  `backend/tests/test_show_graph_edges.py`.
- **Shapes:** `frontend/e2e/show-graph-shapes.spec.ts` (`@ci`, about 3 minutes).
  Opens every reference model in every view it has (each composition,
  flattened, PyTorch) and with CIMs shown, asks show_graph for its own picture,
  and checks every node: its shape kind is show_graph's (oval, circle, double
  circle, octagon, double octagon, box; double outlines included), and its
  width-to-height ratio is within 5% of show_graph's. Sizes may differ
  (PsyNeuView's text is bigger); proportions may not (#385). On a mismatch it
  attaches to the run's results a side-by-side sheet (`shape-mismatches.png`:
  PsyNeuView's node next to show_graph's drawing of it) and a table
  (`shape-mismatches.md`: model, view, node, expected shape and ratio, actual).
  The backend side, that show_graph's shapes reach the page, is
  `backend/tests/test_show_graph_shapes.py`.
- **The show_graph tab's options:** `backend/tests/test_show_graph_options.py`
  (pytest) has one test for each cause found of an option failing, and
  `frontend/e2e/show-graph-options.spec.ts` (`@ci`) presses them in the page
  (#773). Two sweeps go over every model; run both **before each release**:
  `backend/.venv/bin/python backend/scripts/show_graph_sweep.py --out
  sweep.json` asks for every option alone, in pairs and all together, for every
  composition, and for each again afterwards (half an hour or so; `--quick`
  leaves out the pairs, and the Python it is run with decides the PsyNeuLink),
  and `frontend/e2e/show-graph-options-sweep.spec.ts` presses them in the real
  tab, quickly too.
- **Layout:** `frontend/e2e/show-graph-agreement.spec.ts` compares the Like
  show_graph layout with show_graph's picture (rows, order, edge courses, each
  self-loop's side and size, how far each line strays from show_graph's course,
  its sharpest corner and its number of curve pieces (#771), and a shape score
  per view); its `@ci` test holds representative models. The limits for lines are
  in `src/utils/layoutAgreement.ts`. `frontend/e2e/self-loops-apart.spec.ts`
  holds that two nodes' self-loops keep clear of each other. It also compares
  each node's outline color, and whether its line is heavy (#812,
  `frontend/src/utils/outlineAgreement.ts`).
- **Layout switches keep the model in view** (#895):
  `frontend/e2e/layout-switch-fits-view.spec.ts` (`@ci`) switches Layout
  Auto/Custom and presses Reset Custom Layout on the horse race, and checks
  every node is in view each time. `frontend/e2e/layout-switch-fits-every-model.spec.ts`
  does the same for every bundled reference model, one test each. It takes
  several minutes, so it is not in the PR gate. It is tagged `@release`, and
  the release script runs it **before each release candidate**
  (`gh workflow run e2e.yml --ref devel -f mode=release`, about 5 minutes),
  stopping the release if it fails. Locally:
  `npx playwright test e2e/layout-switch-fits-every-model.spec.ts`.
  Any slow check that should guard every release can join it by carrying the
  `@release` tag.

### Executable tutorials

Each tutorial is **both a doc and a test**: the Playwright spec drives the live
app through the documented steps, asserts the behavior (e.g. a "Results (N
trials)" panel appears; editing a node's gain updates the code to `gain=2.5`; a
dangling projection renders a phantom node; training reaches "Training
complete"), and writes the screenshots the Markdown embeds. So the docs can't
silently drift from the app. See [tutorials/README.md](tutorials/README.md).

### Nothing hidden on the graph (a ratchet) {#nothing-hidden}

Design principle 3 says nothing on the graph is hidden or confusing (#389).
`e2e/nothing-hidden.spec.ts` (`@ci`, about 1.5 minutes) checks it. It opens seven
models, each on a freshly loaded page:

- the basic Stroop reference;
- EGO, in its nested, flattened and PyTorch views;
- MontagueDayanSejnowski96;
- Botvinick, for its pairs of opposite arrows;
- Kalanthroff, whose Layered view stacks nodes closer than a line's clearance (#513);
- Cohen & Huston's horse race, whose show_graph courses graze COLORS_INPUT at the canvas's node sizes (#525);
- `demos/nested_compositions.py`.

Each view is measured in every layout it offers: Custom (where it has saved
positions), Layered with the direction fixed at Bottom-Up, and Like
show_graph, with Line names turned on (#508). Each is fitted to the window and
scored in flow units, so zoom doesn't matter. The scoring is `src/utils/nothingHidden.ts`, unit-tested in
`nothingHidden.test.ts`.

| Check | Rule |
|---|---|
| Lines through nodes | A line inside the oval of a node it doesn't connect to, for 4 units or more. Composition frames don't count. **Must be 0.** |
| Lines near nodes (#525) | A line within the gap (the setting's default, 8 units) of the oval of a node it doesn't connect to, for 4 units or more; a node one of the line's ends sits on is one it connects. **Must be 0.** |
| Nodes on nodes | Node boxes (not frames) that intersect. **Must be 0.** |
| Line ends sharing a point (#587) | Two lines' ends on the same node within 5 units of each other, where a reader sees one end. **Must be 0**; in Standard, no more than show_graph's own picture has (scored at its double tolerance). |
| Lines on lines | Pairs of lines within 5 units of each other for more than 30 units (a crossing doesn't count), and the total length. **May not go up.** Length may move by 12 units, a sample or two. |
| Wiggles and hooks (#416) | Ripples shorter than 80 units between two changes of direction, and a line turning back on itself by more than 150°. **May not go up.** |
| Line length and control points (#597) | Goals 2 and 3 of the routing order (design principle 3): the lines' total length, along each path as drawn, and their total control points, the points each path is drawn through between its ends. **May not go up.** Length may move by half a per cent (at least 12 units). |
| Line names on nodes (#508) | A line name's box that intersects a node's box (not a frame's). **Must be 0.** |
| Line names on names (#508) | Pairs of line-name boxes that intersect. **May not go up** (0 in every view today). Placing the names must take under 30 ms (under 5 ms on EGO). |
| Standard | The canvas may draw show_graph's own overlaps but may not add any. It nudges show_graph's overlapping lines apart (#389), so its baseline can be below show_graph's own, and keeps every course the gap clear of nodes it doesn't join (#525); the two passes together must take under 200 ms (about 53 ms on EGO's largest views on a Mac since #694 straightens nearly straight lines; 100 to 126 ms on CI). show_graph's picture comes from the same Graphviz, using the description the app fetched. It is mapped to the canvas's scale and scored at twice the tolerance. Every pair of lines on lines on the canvas must be one that picture has too. Lines on lines may rise above the baseline only as far as show_graph's own. |

**Force (#967).** A second test opens the models with a nested composition
(EGO and `demos/nested_compositions.py`) in the developer-only Force style,
with every composition unfolded, and holds one rule: no line runs behind a
frame it doesn't belong to (more than 30 units of it inside the frame's edge,
where neither end is the frame or a node inside it). **Must be 0.** Layered
and Like show_graph keep this by laying frames out as clusters; Force and
Radial route their lines around such frames (`src/utils/lineObstacles.ts`,
unit-tested on EGO in `lineObstacles.test.ts`). The rest of Force's score is
printed, not held: Force has no baseline.

The baseline is `docs/testing-coverage/nothing-hidden-baseline.json`, keyed by
`model | view | layout`. It also records how many nodes and lines each view
drew, and how many line names, so a view that stops drawing can't pass by
having nothing to overlap.

**The study.** `PNV_NH_STUDY=1` scores every reference model and view instead
(no ratchet), and `PNV_NH_STUDY_OUT=<file>` writes the numbers to a file.

**CI is the reference (#738).** The counts depend on the machine the
browser draws on: the page measures each node's text in the system's fonts,
and a Mac draws some views a few units longer or shorter than CI's Linux
runner (the basic Stroop's Standard lines total 620 on a Mac, 603 on
CI). It is not Graphviz: the canvas and show_graph's picture are both laid out
by the WebAssembly Graphviz in `node_modules` (16.1.0, locked by
`package-lock.json`), the same everywhere, and the system's `dot` is used only
for the show_graph panel's picture. Nor PsyNeuLink: show_graph's description
is the same text from 0.19, 0.20.2 and 0.21.1 in the views scored here. So:

- **On CI** (or with `PNV_NH_REFERENCE=1`, on a machine that draws as CI
  does) the committed baseline is held, as before. Each such run attaches the
  baseline it would write, `nothing-hidden-baseline.json`, to the test in the
  run's results (CI's `playwright-results-<run id>` artifact).
- **Anywhere else** the rules that need no baseline still hold (nothing
  through a node or in its gap, no nodes on nodes, names off nodes, nothing
  show_graph keeps apart, the same nodes, lines and names). The counts are
  held to the machine's own baseline, `frontend/e2e/.local/nothing-hidden-baseline.json`
  (git-ignored), if one was made there for the same browser, Graphviz and
  PsyNeuLink. Without one they are reported, not held, and the test says why
  (an annotation, "nothing-hidden counts not held", and a line in the output,
  with CI's comparison for information).

To hold the counts on your Mac while you work, make its baseline on the base
branch first, then run as usual on yours:

```
cd frontend && npx vite build
PNV_NH_UPDATE_BASELINE=1 PW_PROD_PORT=<port> PYTHONPATH=$PWD/../backend \
  npx playwright test e2e/nothing-hidden.spec.ts      # on origin/devel: writes e2e/.local/
```

**When a number improves**, CI's run passes and prints which numbers
improved. Lower the committed baseline in the same pull request, so the gain
is locked in: download the run's `playwright-results-<run id>` artifact and
copy the `nothing-hidden-baseline.json` attached to this test over
`docs/testing-coverage/nothing-hidden-baseline.json`. On a Mac,
`PNV_NH_UPDATE_BASELINE=1` writes only the Mac's own baseline, never the
committed one, so a Mac's numbers can no longer reach CI's file by accident
(the 2026-12-08 entry in [catches.md](ci/catches.md)).

Raise the baseline the same way, only on purpose, and say why in the pull
request: the diff of the JSON shows exactly what got worse.

**Layout that changes between runs:** a measurement listed in `UNSTEADY` in
the spec, with its reason, is held only to the must-be-0 rules, not to its
baseline. The list is empty: EGO's PyTorch view in Layered was on it until
#441 made that layout the same from run to run.

`PNV_NH_MODELS=a.py,b.py` narrows the models while you work on one. The
models left out are then reported as not measured.

The full study is in the #389 review notes: every reference model, the marked
screenshots and the design options. This check is the part of it sized for CI.

### The crash guard: no test run may crash Python (#684) {#crash-guard}

Nothing may ever crash on the user's machine, so nothing may crash on a
developer's machine or a runner either. On macOS a Python process that
crashes makes the system write a crash report to
`~/Library/Logs/DiagnosticReports` (`Python-<date>.ips`, `python3.13-<date>.ips`)
and may show "Python quit unexpectedly". **Any new Python crash report during a
run fails the run**, and the failure names the test that was running when macOS
caught the crash (matched by the report's capture time), with the crashing
thread's top frames:

- **pytest** (every local run and every CI job): `backend/tests/crash_guard.py`,
  registered in `conftest.py`. Under `-n auto` the controller checks once, at
  the end, for all workers.
- **Playwright**: `frontend/e2e/crashGuard.ts`. The global setup notes the
  reports already there, `crashGuardReporter.ts` notes when each test ran, and
  the global teardown fails the run on a new report.
- **CI's macOS job** (`macOS PyTorch runs`): `python backend/tests/crash_guard.py
  snapshot FILE` as an early step and `… check FILE` as the last, so a crash
  outside pytest fails the job too.

It looks at the real home folder even when `HOME` is a temporary one. On Linux
and Windows there is no such folder and the guard does nothing; there a crash
shows as a worker dying from a signal, which the app itself records, says in
plain words, restarts and lists in the diagnostics
(`backend/app/services/worker_crashes.py`, `engine_crashes` in
`/api/settings/info`). `tests/test_worker_crashes_684.py` makes real workers
crash on Linux only, never on a Mac.

`PNV_CRASH_GUARD=off` turns the guard off for one run (say, while crashing
Python on purpose). `PNV_CRASH_REPORTS_DIR` points it at another folder (its
own tests use a stand-in).

**Never dump a running model's stack from another thread.**
`faulthandler.dump_traceback_later` (and pytest's `faulthandler_timeout`, which
uses it) reads another thread's frames without pausing it. On CPython 3.12 and
3.13 that can crash Python within seconds while a model runs (#684; repro in
`upstream_repros/cpython-faulthandler-watchdog/`). A time limit ends the
worker from outside instead (SIGTERM, wait, SIGKILL; #681), and
`test_nothing_dumps_a_running_model_s_stack` fails if any of these comes back.

## CI workflows

Under `.github/workflows/`. All run on `ubuntu-latest` and install PsyNeuLink
at the version in `backend/uv.lock` (PsyNeuLink pulls `torch`, so a disk-cleanup
step reclaims runner space first).

All four run on **every PR to `devel`** (and `devel` pushes), gated by a cheap
`changes` job so only the relevant expensive job actually runs (see
[Path filtering](#path-filtering-and-required-checks)). They also run on
`devel-unsafe`.

### The `feature/tutorials` cheap tier

Tutorial work lands on the `feature/tutorials` integration branch (#1180), and
PRs into it get a **deliberately reduced** set of checks:

| Runs on a tutorial slice | Cost | Runs once, at the PR into `devel` | Cost |
| --- | --- | --- | --- |
| `typecheck (tsc)` | ~30s | `tutorials` | ~14 min |
| `unit tests (vitest)` | ~25s | `e2e` | ~30 min (5 shards in parallel) |
| `mkdocs build (strict)` (path-triggered) | ~20s | `backend pytest` ×2 | ~26–29 min each |
| `Docs drift guard` (on push) | ~7s | | |
| `tutorials`, **only when** walkthrough YAML, tour-named source, `frontend/e2e/`, or `tutorials.yml` changed | ~14 min | | |

The reasoning: **the tutorials suite takes ~2.4 min locally and ~14 min in CI**,
and the difference is almost entirely the PsyNeuLink install. A slice author who
runs it locally has already seen the result CI would report, so paying for it on
every slice buys little. The exception is a slice that changes the walkthroughs
themselves: the tutorials suite runs on those, because until it did, the
walkthrough specs had never run in CI at all. The full suite still gates the merge into `devel`, against
everything the branch accumulated. Actions spend here is capped with stop-usage
on (#991), so this is a real constraint rather than tidiness.

**If you are writing a tutorial slice, run the suite locally before opening the
PR** — CI runs it only for walkthrough changes:

```bash
cd frontend && npx playwright test e2e/tutorials
```

| Workflow | Runs | Runs when the diff touches | PsyNeuLink ref |
| --- | --- | --- | --- |
| `tutorials.yml` | Tutorial e2e suite, in 5 parallel shards plus the `tutorials` check ([below](#e2e-shards)) | `frontend/**` or `backend/**` | the lock's |
| `backend-tests.yml` | `backend/tests` | `backend/**` | the lock's |
| `typecheck.yml` | `tsc -b`, vitest, the style check (`style-report.mjs --check`) | `frontend/**` | — (no PsyNeuLink) |
| `e2e.yml` | Broader e2e (CI subset, `test:e2e:ci` = specs tagged `@ci`), in 3 parallel shards plus the `e2e` check ([below](#e2e-shards)) | `frontend/**`, `backend/uv.lock` | the lock's |
| `container-image.yml` | Builds the deployment image, runs it, converts it to Apptainer | `backend/**`, `frontend/**`, `Dockerfile` | the lock's |
| `backend-tests-pip.yml` | `backend/tests`, installed with pip | every night, and changes to how the backend is installed | 0.20.2.0, the newest release, and `devel` |

**Which PsyNeuLink CI tests** (#790). The main tests run on the PsyNeuLink
release in `backend/uv.lock`, now **0.21.1.0**: the newest release, and what a
fresh `make install` gets. The lock is the only place that says so; the
workflows, `scripts/ci-install-backend.sh` and the `Dockerfile` all read it.
The nightly run covers the rest of what people have. Decided with the owner
(#790):

- **We test with** PsyNeuLink's newest release and the one before it, so nobody
  is stuck the day a new one comes out. Its `devel`, which a new Mac app install
  gets, is tested as an early warning. "The one before it" is **0.20.2.0** for
  now, the last release before the 0.21 ones.
- **We don't promise to support old versions.** With anything older, PsyNeuView
  isn't blocked, but suggests updating. A problem that only happens there is
  answered with "please update".
- **Fixes go into the newest PsyNeuView only.**

When PsyNeuLink brings out a release, run
`cd backend && uv lock --upgrade-package psyneulink`, change the version above,
and let CI test it. Read every failure: it is a bug of ours, a change in
PsyNeuLink, or a test that assumed the old version, and the PR says which.

**Every bundled model** (#765, #806). The tests that export or convert every
demo, reference and Library model take about 10 minutes, so they run once, in
their own job of `backend-tests.yml`, "backend pytest (every model)"; the other
jobs skip them, and the nightly pip job runs them on PsyNeuLink's devel. A test joins by using the mark in `backend/tests/every_model.py`.
To run them yourself: `PSYNEUVIEW_EVERY_MODEL=1 pytest <file>`.

**The lock** (#247). `backend/uv.lock` holds every Python package at an exact
version, PsyNeuLink's included, and CI builds from it with `uv sync --frozen`.
The Mac app installs everything else from it, then the user's chosen
PsyNeuLink on top.
PsyNeuLink's source is deliberately *not* pinned in `pyproject.toml`
(`[tool.uv.sources]`): `uv pip install -e backend/` obeys such a pin, and
would replace the PsyNeuLink every existing Mac app and Settings switch chose.
`backend-tests.yml` fails if the lock is stale (`uv lock --check`). To update
the packages, run `uv lock --upgrade` in `backend/` and let CI test the result.

**The standard-tools job** (`backend-tests-pip.yml`, #259). Every other backend
job builds from the lock with uv. This one installs the usual way (`python -m
venv` + `pip install -e "backend/[dev]"`) at the newest versions pyproject
allows, runs the suite, and keeps `pip freeze` as an artifact. It also checks
that `make install` takes the pip route with no uv, a broken uv, or
`USE_UV=0`. It runs nightly, on PRs that change how the backend is installed,
and on demand, and isn't a required check: an upstream release can break it
with no change here, and that is for fixing, not for blocking unrelated PRs.

**The nightly alert** (`nightly-alert.yml`, script `scripts/nightly_alert.py`,
#790). Says on one issue, "Nightly check against PsyNeuLink", when the nightly
run of the standard-tools job failed, was cancelled or never ran: which tests,
on which PsyNeuLink, and what changed since the last good run (PsyNeuLink's
commits, the Python packages, our own commits). It comments when something new
is wrong and when it's good again; the same failure on later nights only
updates the description. It reopens that issue rather than opening a second,
and never closes it. It runs after each nightly, at 13:43 UTC, and on every
merge to `devel`, so a nightly that never started is noticed too. To see what
it would say now, without changing anything:
`python3 scripts/nightly_alert.py --dry-run`.

**The code scan** (`code-scan.yml`, script `scripts/code_scan.py`, #243). Checks
across PsyNeuView and the Mac app for patterns no single PR shows: two files
whose names differ only in capitals, pip where uv belongs, a `[tool.uv.sources]`
pin of PsyNeuLink, the product's old name, platform checks on
`navigator.platform`, `shell=True`, and TODOs with no issue. The report goes in
the run's summary (and locally to `.planning/code-scan/`). It runs on every
`devel` merge, on demand, and on PRs that change the scanner; it fails, and
comments on #243, only on a new high-severity finding, one no open `code-scan`
issue names by its `scan:<id>`. Not a required check. Its own tests are
`backend/tests/test_code_scan.py`. New checks come from bugs that turn out to
be patterns; add them there and on #243.

**Path filters** keep doc-only or unrelated PRs from spending CI minutes.

**Playwright browser install** (`e2e.yml`, `tutorials.yml`; #931). The install
used to hang on a stalled apt mirror and burn the whole job timeout. It now runs
as two separate steps, each with its own `timeout-minutes`, a per-attempt
`timeout`, and a plain shell retry loop: system deps
(`npx playwright install-deps chromium`, 5 min per attempt, 2 attempts, with apt
network timeouts so a stall errors out) and the browser download
(`npx playwright install chromium`, 2 min per attempt, 3 attempts). The browsers
in `~/.cache/ms-playwright` are cached under `playwright-<OS>-<Playwright
version>`; a hit skips only the download, never the apt deps. The cache is saved
right after the download rather than at job end, so a job that later fails or is
cancelled still fills it.

### The experimental AI assistant, off and on (#200, #458) {#assistant-states}

The AI assistant ships as an experimental feature, off by default. So CI tests both states.

- **Backend.**
  - `backend pytest` (and 3.14) runs with `PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=0`, as users have it. `tests/conftest.py` skips the assistant's own test files then, and `tests/test_assistant_experimental.py` proves the assistant is absent.
  - **`backend pytest (assistant on)`** runs the whole suite with it on. It then runs the runner guard under the worker pool, and the guard's and the sandbox's attacks with every run sandboxed.
  - **`macOS PyTorch runs (#458)`** (`macos-latest`) runs `tests/test_torch_runs_macos.py` and `tests/test_no_fork_on_darwin.py` with the assistant off and on, then under the OS sandbox, and the crash guard's own tests. A run that makes macOS write a Python crash report fails, and so does the whole job when any step leaves one ([the crash guard](#crash-guard), #684).
- **Browser.** The e2e shards run `@ci` with the assistant off. The specs that stub the assistant also stub the switch, so they run there too; those that need the real backend's assistant skip. A fourth matrix entry, **`e2e shard assistant on`**, runs `--grep @assistant` with it on.
- **Locally**, set `PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=1` for pytest or Playwright to run the "on" state. Leave it unset or `0` for "off". The suite fixes it to `0` when unset, so your own Settings never decides it.

### The e2e shards {#e2e-shards}

`e2e.yml` (#295) runs the `@ci` specs as **5 shards on 5 runners at once**,
because one runner had grown to about an hour of tests and was hitting its
75-minute limit. It started with 3; by December 2026 the third ran past 75
minutes under a busy queue, with no test failing, so it became 4; the rc4 batch (#840) pushed the second of four past 75 minutes the same way, so it became 5. Each shard (`e2e shard 1/5` to `5/5`) installs everything,
builds the frontend and starts its own servers, exactly as the single job did,
then runs `playwright test --grep "@ci\b" --shard=N/5`. Playwright hands each
shard a run of whole spec files in name order, a fifth of the tests each
(`workers: 1`, `fullyParallel: false`, so files never split). One failing
shard doesn't stop the others.

- **One check.** A last job named **`e2e`** passes only if all five shards
  passed (or if the `changes` job skipped them all). It is the check `devel`'s
  branch protection requires, so the shard jobs need no protection entry, and
  adding a shard needs no admin change. It runs even when a shard fails or
  times out, so the check goes red instead of skipped.
- **One report.** Each shard uploads a Playwright *blob* report (results,
  traces, screenshots, videos; kept 1 day). The `e2e` job merges them with
  `npx playwright merge-reports` into the **`playwright-results-<run id>`**
  artifact: the HTML report plus `results.json`, kept 14 days after a failure
  and 3 after a pass. Open it with `npx playwright show-report <folder>`.
- **Passed only on retry.** CI retries a failed test once. Every attempt
  records a trace, kept only when that attempt failed (`trace:
  "retain-on-failure"`, #359), so a test that failed and then passed still has
  its failed attempt's trace and screenshot in the merged report, under the
  test's "Retry #0" tab. The `e2e` job lists such tests in its job summary
  under **Passed only on retry** (`frontend/scripts/retry-summary.mjs`, run on
  the merged `results.json`).
- **Balance.** Playwright splits by test count, not time. Measured against a
  full `@ci` run (2026-11-18: about 65 minutes of tests in all) and today's
  127 files, that gives about 21, 21 and 24 minutes of tests per shard, plus
  about 4 minutes of setup each. If one shard drifts well ahead, read per-file times out of the
  merged `results.json` (sum each file's test durations) before moving
  anything; a test-heavy file of short tests and a one-test file of long ones
  are what tip it.
- **Timeout.** 75 minutes per shard stays as a safety net.
- **Manual runs.** "Run workflow" (`gh workflow run e2e.yml --ref <branch> -f
  mode=ci`) runs the gate's `@ci` suite on any branch; `smoke` and `full` are
  sharded the same way.
- **Tutorials** (`tutorials.yml`, #891) are sharded the same way, in **5
  shards**, each on its own runner with its own build, servers and temporary
  home folder, so `workers: 1` still holds inside each shard.
  `tour-demo.tutorial.spec.ts` (17 walkthroughs, about 11 of the suite's 33
  minutes of tests) runs alone as `tutorials shard tour-demo`; every other
  spec runs in `tutorials shard 1/4` to `4/4`, which leave tour-demo out with
  `--grep-invert`. Playwright splits by test count, and tour-demo sorts last
  beside the other slow specs, so any count-based split put it and them in
  one shard; split three ways, the other specs still left one shard with 12
  of their 22 minutes (`orientation` and the first `pnl-*` specs). A last job named **`tutorials`**, the required check,
  passes only if every shard passed, and merges their blob reports into the
  **`tutorials-results-<run id>`** artifact. As one job the suite took 33 to
  46 minutes and outgrew its limit; each shard now has 30. The shard names
  must not start with `e2e shard`: the release script reads those as the
  e2e suite.

**What CI caches** (#1368). The repo's Actions cache holds 10 GB, and GitHub
evicts the least recently used entries past that. Kept: the Playwright browsers
(~250 MB), npm (~70 MB), and pip for the docs build (small). Not kept: pip for
the jobs that install PsyNeuLink (`backend-tests.yml`, `tutorials.yml`,
`e2e.yml`). Those pull torch with its CUDA wheels, about 2.8 GB per cache, and
the key moved with every `pyproject.toml` version bump, so each PR saved
another copy; three filled the quota and evicted the browser cache, which was
then re-downloaded on about 40% of runs. Before adding a cache, check
`gh api repos/OWNER/PsyNeuView/actions/cache/usage` and keep the total well
under 10 GB.

**CPU-only torch in CI** (#687). The Linux jobs install the backend with
`scripts/ci-install-backend.sh`: everything from `backend/uv.lock` as before,
except torch, which comes from PyTorch's CPU index at the lock's version
(`scripts/ci_cpu_torch.py` reads both from the lock). PyPI's torch pulls about
2 GB of CUDA wheels on Linux (`nvidia-*`, `cuda-*`, `triton`) that a runner
without a GPU never uses, and one of them timing out failed a release batch
(#686). The download drops from about 2.9 GB to about 0.5 GB. The script fails
if any `nvidia-*` package is installed, and
`backend/tests/test_ci_cpu_torch.py` fails if a Linux job installs the backend
any other way. The lock is unchanged, so users and the macOS app (which has no
CUDA) are unaffected; the macOS job installs straight from the lock. uv waits
up to 300 s per download and retries five times (`UV_HTTP_TIMEOUT`,
`UV_HTTP_RETRIES`). The uv cache stays off: setup-uv's cache keeps only wheels
built locally unless pruning is turned off, and unpruned it would be about
0.5 GB per Python version per lock, a new copy with every version bump.

### Automatic code review (CodeRabbit)

Every PR to `devel` gets a review from CodeRabbit, a GitHub App, within minutes (#246). It isn't a required check: its comments are advice, and the gate stays CI. Its instructions are our house rules, in `.coderabbit.yaml` at the repo root:
- no other people's names;
- plain English;
- installs use uv;
- the palette and `<button>` rules;
- one control per setting;
- show_graph's conventions;
- a regression test with every fix.

When a reviewer, human or CodeRabbit, keeps catching the same thing, add it there, and add it as a check to the standing code scan (#243). Ask CodeRabbit follow-up questions by mentioning `@coderabbitai` in a PR comment.

## Running locally

### A temporary home for every e2e run (#738) {#temporary-home}

Every Playwright run (the `@ci` set, the tutorials, any single spec) runs with
a **temporary home**: `playwright.config.ts` sets `HOME` to the run's own
folder (`<PW_SESSION_TMP>/home`), in the runner, its workers and the backend,
so `~/.psyneuview`, `~/.psyneuview.json` and every cache under `~` are
throwaway ones. You don't set `HOME` yourself, and setting it changes
nothing. What still needs the real home is only read from it:

- **The browsers** Playwright installed: `PLAYWRIGHT_BROWSERS_PATH` is set to
  the real home's cache (unless you set it).
- **A managed PsyNeuLink copy** under the real `~/.psyneuview/sources` (the
  Mac app's venv imports PsyNeuLink that way): the backend is told the folder
  in `PSYNEUVIEW_READONLY_CLONE_ROOT`, so such an install is still GitHub's
  (read-only), never taken for a checkout of your own; nothing clones, fetches
  or keeps state there. When the venv's PsyNeuLink lives there, Python writes
  no compiled files (`PYTHONDONTWRITEBYTECODE=1`) and git takes no optional
  locks (`GIT_OPTIONAL_LOCKS=0`).
- **The crash guard** reads the real `~/Library/Logs/DiagnosticReports`.

**The guard.** The backend and every model worker it starts refuse any write
under the real `~/.psyneuview`, `~/.psyneuview.json` or the old name's `~/.psynewview.json`
(an audit hook, `backend/app/services/real_home_guard.py`, armed only by the
harness's `PSYNEUVIEW_TEST_FORBIDDEN_WRITES`) and log it; the global
teardown (`e2e/realHomeGuard.teardown.ts`) fails the run on any, naming the
path and the code that tried. `e2e/real-home-untouched.spec.ts` (`@ci`)
checks the arrangement: the temporary home in the backend and the test
process, every data folder outside the real `~/.psyneuview`, the guard armed
and refusing a probe. A server you started yourself and Playwright reused
(`reuseExistingServer` locally) has none of this, and that spec fails.

**Settings that depend on the PsyNeuLink in use.** "Keep Latest development
up to date automatically" is shown only for a PsyNeuLink from GitHub, which
CI installs; `settings-search.spec.ts` tells its page the PsyNeuLink in use is
GitHub's, so every setting is reachable on every machine.

```bash
# Tutorials. Pictures go to frontend/test-results/docs-shots/, not docs/ (#477)
cd frontend && npm run build && npx playwright test e2e/tutorials
# Just one of CI's tutorials shards (#891), or list what it would run:
cd frontend && npx playwright test e2e/tutorials --grep-invert 'tour-demo\.tutorial\.spec' --shard=2/4
cd frontend && npx playwright test e2e/tutorials --grep-invert 'tour-demo\.tutorial\.spec' --shard=2/4 --list
cd frontend && npx playwright test e2e/tutorials/tour-demo.tutorial.spec.ts
# Retake the committed docs pictures (see "Retaking docs pictures" below)
cd frontend && npm run tutorials:capture

# Backend environment, from backend/uv.lock (#247). A new one gets the lock's
# PsyNeuLink; an existing one keeps whichever PsyNeuLink you chose. uv is used
# only when `uv --version` works; it says which route it took (#259).
make install
# Without uv: venv + pip from backend/pyproject.toml, whatever is installed
make install USE_UV=0

# Backend suite (do NOT set PSYNEUVIEW_TEST_MODE globally — tests set their own
# mode; setting it breaks the "reset endpoint hidden in production" test).
# --no-sync: a plain `uv run` first re-syncs to the lock, which would put the
# locked PsyNeuLink back over one you chose.
cd backend && uv run --no-sync pytest tests -q

# Typecheck
cd frontend && npx tsc -b

# The CI e2e suite, as CI runs it, or just one of its five shards (#295):
cd frontend && npm run test:e2e:ci
cd frontend && npm run test:e2e:ci -- --shard=2/5
# See which spec files a shard would run, without running them:
cd frontend && npx playwright test --grep "@ci\b" --shard=2/5 --list
# Open a CI run's merged report (the playwright-results-<run id> artifact):
gh run download <run id> -n playwright-results-<run id> -D /tmp/pw-report
npx playwright show-report /tmp/pw-report
```

## Retaking docs pictures

The tutorial specs, the reference-model walkthroughs
(`e2e/tutorials/models/model-walkthroughs.spec.ts`) and the docs-shot specs
(`e2e/docs-shots-*.spec.ts`) take the screenshots the docs show. A plain test
run **does not touch the committed pictures** (#477): it writes them under
`frontend/test-results/docs-shots/<path under docs/>`, which git ignores and
Playwright clears at the start of each run. Look there to see what a run
captured.

To retake the committed pictures, ask for it with `PNV_DOCS_SHOTS=1`:

```bash
cd frontend && npm run build
PNV_DOCS_SHOTS=1 npx playwright test e2e/tutorials            # tutorials + reference models
PNV_DOCS_SHOTS=1 npx playwright test e2e/docs-shots-saving.spec.ts
npm run tutorials:capture                                     # the same, against the dev server
```

Then commit the pictures on their own, in a branch for that, and review them
first: pixel noise alone changes most of them.

- **Taking a new picture:** get the folder from `docsShotsDir("<path under
  docs/>")` or `docsShot(...)` in `frontend/e2e/docsShots.ts`. Never build a
  path into `docs/` in a spec: `src/docsShotsGuard.test.ts` fails if one does.
  Reading from `docs/` (a page, an inventory) is fine; list the file and the
  exact path in that test's `READS_ONLY`.
- **CI** never sets `PNV_DOCS_SHOTS`, and the e2e and tutorials workflows fail
  if a run left anything under `docs/` changed.
- **Retaking from CI (#968):** every tutorials shard uploads the pictures it
  took as the `docs-pictures-<shard>` artifact, laid out as under `docs/`.
  Pictures taken there come out the same way every time, unlike a laptop's
  fonts and window. To retake one, download the artifact from a green run
  (`gh run download <run id> -n docs-pictures-<shard>`), look at it, and copy
  it over the committed one.
- **Committing after a test run:** stage paths by name, not `git commit -a`,
  and check `git status` shows no `docs/**/*.png` you didn't mean to change.

## Conventions & maintenance

- **Ship regression coverage with each fix/feature** — an e2e or pytest test that
  would catch the bug. Don't close a bug without one (or a note on why not).
- **User-facing changes must keep the tutorial specs green** and update the
  matching `docs/tutorials/*.md` in the same change.
- **To add a spec to the CI e2e run, tag it `@ci`.** `npm run test:e2e:ci`
  runs `playwright test --grep "@ci\b"`, and that tag is the only thing that
  decides; there is no list of files to update. Tag the file's top-level
  `test.describe("…", { tag: "@ci" }, …)`, or each top-level test when there
  is no describe. A spec CI shouldn't run says why in a header line,
  `Not in CI: <slow | needs a network | superseded | broken | measurement |
  pictures only | local only | should be added>: <detail>`, inside the file's
  leading comment block (imports may come before it); one further down
  doesn't count (#392). A vitest
  (`ciSpecs.test.ts`) fails on a spec with neither, so a dropped tag can't
  take a spec out of CI unnoticed; `python3 scripts/test_map.py --check` in
  the Frontend workflow and the docs build check the same. Tutorial specs are
  never tagged `@ci` — they run in `tutorials.yml`.
- **Nothing shared to update (#380).** There used to be a checked-in list of
  CI specs (`frontend/e2e/ci-specs.txt`) and committed What's tested pages
  (`docs/testing-coverage.md`, `docs/testing-coverage-tests.md`) that CI
  required to be current. Nearly every pull request edited them, so every pull
  request conflicted with every other one. Both are gone: the tag is the list,
  and the pages are built by the docs build (`scripts/mkdocs_hooks.py`) and
  kept as the Frontend workflow's `whats-tested-<run id>` artifact. The
  hand-kept inputs in `docs/testing-coverage/` (the coverage and agreement
  snapshots, `gaps.md`) are still committed; they change rarely.
- **Shortcuts: press `ControlOrMeta`, never `Control+` or `Meta+`.** The test
  browser reports the platform it really runs on (#402): a Mac reports macOS and
  the app listens for ⌘, Linux CI reports Linux and the app listens for Ctrl.
  Playwright's `ControlOrMeta` follows the same machine, so `ControlOrMeta+s`
  saves on both. (Playwright's "Desktop Chrome" profile used to tell the page it
  was on Windows, so on a Mac the app ignored ⌘ and specs passed or failed
  differently locally and on CI.) Where a spec checks the key the app shows,
  use `modLabel("1")` from `frontend/e2e/hostPlatform.ts` ("⌘1" on a Mac,
  "Ctrl+1" elsewhere). A spec about one platform's behaviour sets that platform
  itself, with `test.use({ userAgent })` or an init script, as
  `graph-click-conventions.spec.ts` and `narration-voice-setting.spec.ts` do.
  `host-platform.spec.ts` fails if the mismatch comes back.
- **Log what CI catches** — when a CI failure turns out to be a real bug, add a
  row to [ci/catches.md](ci/catches.md) in the fixing PR, apply the
  `ci-caught` label (`gh issue list --label ci-caught`) and comment on the
  issue. See [Keeping the record on the issue](issue-workflow.md).
- **Keep this doc current** when suites or workflows change.

## Current footprint

- ✅ Run & report on every PR to `devel`: **tutorials**, **backend pytest**
  (incl. the reference-model equivalence matrix + runnability gate),
  **typecheck**, and the curated **e2e** subset.
- 🔒 **Required to merge** (`devel` branch protection): **`tutorials`**,
  **`e2e`**, **`typecheck (tsc)`** — a red one blocks the merge button. Backend
  `pytest` runs and reports but is **not** yet required.
- ⏸️ e2e: the full / smoke sets stay manual (`workflow_dispatch`); four specs are
  excluded from the auto gate pending fixes (#728).

### Path filtering (and required checks) {#path-filtering-and-required-checks}

Each workflow triggers on *all* PRs to its gated branches — `devel`,
`devel-unsafe`, `feature/tutorials` — with no trigger-level path filter, and
a cheap `changes` job decides whether the expensive job runs. A skipped job
reports a **skipped** check, which counts as **passing** — so a docs-only PR
skips the installs yet still satisfies the required checks and merges freely.

The diff is taken from the **merge commit's first parent** — the base branch as
it stands now — not from `pull_request.base.sha`, which is the base as it was
when the PR was opened. Diffing from the latter also sweeps up everything the
base gained since, so an old branch runs gates it never touched (#989).

**Version bumps skip the heavy jobs (#299).** When the path filter says "run",
the `changes` job of backend pytest (both Python versions), tutorials, e2e and
the pip suite then asks `scripts/version_only_diff.py` whether the diff is only
a release's version bump: the `__version__` line in `backend/app/__init__.py`,
`version` in `backend/pyproject.toml`'s `[project]` table, and psyneuview's own
`version` in `backend/uv.lock`. If so, those jobs skip; devel already passed
them on the same code. Any other change in the same PR, any other line in those
files, or any error runs everything. The cheap checks (`version-matches-tag`,
`PsyNeuLink pin matches CI`, code scan, docs) still run.
`backend/tests/test_version_only_diff.py` covers the script; it runs in backend
pytest, which any PR editing `scripts/` triggers.

Branch protection on `devel` requires `tutorials` + `e2e` + `typecheck (tsc)`
(strict/up-to-date **off**, admins **not** enforced, no PR-review requirement).
To adjust the required set, edit `devel`'s protection
(`gh api repos/OWNER/PsyNeuView/branches/devel/protection`).

Tracked under the testing-footprint umbrella **#652**; tutorials umbrella **#662**.

## Keeping this doc current

This doc drifts silently when a suite or workflow changes without a matching
edit here. Three guards:

1. **Per-PR:** any PR that adds/changes a suite, workflow, required check, or the
   PsyNeuLink pin must update this doc in the same PR (call it out, like the
   [catches ledger](ci/catches.md)).
2. **Automated (every `devel` merge):** the `Docs drift guard` workflow
   (`.github/workflows/docs-drift-guard.yml`, script `scripts/docs_drift_check.py`)
   runs on every push to `devel` and to `feature/tutorials`, plus on demand.
   It checks that the PsyNeuLink pin and the gate-workflow list here match the
   actual workflows; on drift it opens/updates a tracking issue and fails the
   run. Run it locally with
   `python3 scripts/docs_drift_check.py`.
3. **Periodic review:** a standing docs-freshness pass re-checks this doc against
   the actual workflows, `backend/tests/`, `frontend/e2e/`, and `devel`'s
   required checks (the parts the automated guard doesn't cover). Tracked as a
   recurring `process` task (#826, under #652).
