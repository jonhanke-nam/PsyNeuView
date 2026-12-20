# The schedule in PsyNeuView

When a node runs, in what order, and when a trial ends. All of it is read and
changed in the **Inspect** tab, in plain words, with PsyNeuLink's own name for it
beneath (decided in [#770](https://github.com/jonhanke-nam/PsyNeuView/issues/770),
which removed the separate Scheduler tab).

New to it? The tutorial [Scheduling: when each node runs](tutorials/18-scheduling.md),
also a guided walkthrough, goes through reading, adding and fixing a
condition on a three-node demo.

## First principle: the code is the source of truth

Every change is one statement in the model's `.py`:

- a condition: `comp.scheduler.add_condition(node, pnl.EveryNCalls(other, 2))`
- a stopping rule: `comp.scheduler.termination_conds = {pnl.TimeScale.TRIAL: …}`
- the mode: `comp.scheduler.mode = pnl.SchedulingMode.EXACT_TIME`

Nothing about the schedule is kept anywhere else. What the code already has is
shown as it is, with a note where something is wrong with it; PsyNeuView never
changes it unasked. A condition made in a loop, by a function, or in another
way PsyNeuView can't rewrite says so, and **Show in code** goes to it.

## Where it is

| Selected | The Scheduling section shows |
| --- | --- |
| Nothing, or a composition | The mode; the order within each pass; every condition, ordering condition and condition with no effect; when a trial and a run end (**Change…**) |
| A node | When it runs (change, add or remove a condition); its place in the order, and its ordering conditions; what waits for it; how often it ran in the last run |
| A scheduling arrow | The ordering condition it draws |

A nested composition has its own schedule, and the same section. Clicking a
node's name selects it on the graph.

## From the Components panel

**Conditions** is the panel's last category: the conditions the PsyNeuLink in
use has, in plain words and the Inspect tab's groups. Search finds one by its
words or by PsyNeuLink's name for it, which is in its tooltip.

- A condition goes on **the node that waits**: drag it there; or click it, then
  the node; or with the keyboard, Enter, Tab to the node, Enter. The nodes that
  can take it light up, as for a function.
- If it needs a node or a number, a small form over the graph asks, for
  instance "After which node should RESPONSE run?". Click that node, or choose
  it from the list. One that needs nothing, such as "At the start of a trial",
  is added at once.
- A node that has a condition already: both, either, or replace, as below.
- **A projection can't have one.** PsyNeuLink runs it when the node it goes to
  runs, so PsyNeuView offers to put the condition on that node.
- **On the empty canvas** it can end a trial of the model instead, if it is one
  that can; inside a nested composition's frame, a trial of that composition.
  The frame's title and border are the composition itself, as a node.
- Refused, with the reason: a controller, a node PsyNeuLink adds, a node the
  code gives no name, a node whose condition only its code can change, and
  conditions in model time where one composition is inside another.

## On the graph

A node's right-click menu has **Remove condition ▸** with each of
its conditions in words, and **Runs when… finishes**, where the next click is
the node it waits for. The Delete key doesn't remove conditions. A small clock
marks each node that has one: hover or focus reads the condition, a click opens
the node's Scheduling section (Settings ▸ Appearance ▸ Scheduling hides it).
Where PsyNeuLink set the condition itself, as in an episodic memory, the clock is
a lighter gray and its sentence ends with "set by PsyNeuLink". It
is placed clear of the nodes, lines, names and badges; a node with no clear
place near it has no clock, and only the Inspect tab says it. Where a node can
never run, a yellow triangle takes the clock's place; where it is why the model
can never finish, a red "no entry". Those two show with the clocks hidden, too.

## A condition that asks a function

**When a function says yes** (`While`) and **When a function says no**
(`WhileNot`) ask one of the model's own functions, each time the node could
run: "Runs whenever ready(A), a function in the code, says yes". Choose the
function, then what each of its arguments gets: a node or a number. The
first starts as a node, the others as a number.
PsyNeuLink passes `context`, `execution_id` and `scheduler` by itself, to a
function that takes them.

- **Offered:** a function the code defines, at the top of the file or where
  the model is built, that returns something and isn't called by the code
  itself (so not one that builds the model).
- **With none,** the form says so and shows one to copy.
- **Changed here** only where the code gives it as the form writes it: the
  function's name, then nodes or numbers, one for each argument it needs.
  Otherwise, such as a lambda, a value given by name, or one for an argument
  with a default (which PsyNeuLink drops), it is shown and **Show in code**
  goes to it.
- **Never guessed about.** What a function will answer can't be known before
  the run, so the warnings about a model that can never finish leave it out.

## Several conditions, and conflicts

PsyNeuLink keeps one condition a node: a second replaces the first. So:

1. A node's conditions are one list: "Runs when **all** / **any** of these are
   true". None comes before another.
2. Each line has its own Remove. With one left, it is a plain condition again.
3. Adding one to a node that has one asks: both, either, or replace.
4. **Ordering conditions** (before, after, together with) are a separate list.
   Inside All or Any, PsyNeuLink fails when the model runs, so PsyNeuView never
   writes that.
5. Two orders that contradict: PsyNeuView asks which to keep. PsyNeuLink would
   follow the last without saying so.
6. An order against one of the model's arrows is allowed; PsyNeuView says so.
7. A condition that can never be met: PsyNeuView warns before adding it, and
   only where it is certain. Elsewhere Stop still works.

## A model that can never finish

A trial goes on until its stopping rule is met: by default, until every node
has run. Where that is **certain** never to happen, PsyNeuView says so in red
and doesn't start the run (#799). Editing and saving always work.

- **What is refused:** Run, Run again, Learn, and so stepping, which steps
  through a run. The page doesn't start it; the server, which checks the model
  as it has just been built, refuses it too.
- **What it says:** what happens, why, and what would fix it: "This model can
  never finish. A trial ends only when every node has run. B waits for the
  first trial to end, and the first trial waits for B." The Inspect tab and the
  Execute tab have all three, a node's tooltip the first two, and the sign beside
  Run the short form. Where the reason isn't a simple one, the conditions are
  shown and nothing is guessed.
- **The fixes** are buttons, each with one Undo, such as **Change "all" to
  "any"**, **Remove the condition**, **Show B** and **Change when a trial
  ends…**. One that changes a condition is offered only if the trouble would
  then be gone.
- **How many trials:** a node that runs only in the first trial makes a second
  one endless. So a run of two is refused ("This run can't get past trial 1"),
  and a run of one is not: **Keep only the first trial** does that. Learning starts counting again at each epoch, and an
  AutodiffComposition at each trial.
- **Never a guess.** What can't be worked out (a value, a custom condition,
  exact time, a rule of its own for when a run ends) is run. So is a model that
  PsyNeuLink would stop with an error of its own.
- A node that never runs in a model that still finishes is a yellow warning, or
  nothing where it is switched off on purpose with Never.

Each claim is held against real runs in `backend/tests/test_schedule_checks.py`:
every refused model has to have hung, in either order PsyNeuLink could have
taken. `PNV_CASES=1500` tries that many random ones.

## A trial with no limit

A trial that waits for a **value** (a threshold, or a decision that steps) may
wait for ever, and only a run can tell. So (#799):

- **Before a run**, in yellow: "This trial has no limit. It ends only when
  DECISION reaches its threshold.", at the node that waits, beside Run and in
  the Inspect tab. **Add a limit…** opens the trial's rule with a number of
  passes beside it, whichever comes first. Nothing is changed until Save. It is
  said only where nothing else in the schedule could end the trial.
- **During a run**, a safety limit on the passes of one trial: 1,000, in
  Settings ▸ General ▸ Running models, where it can be raised or turned off.
  The most any bundled or Library model uses is 10. It is PsyNeuView's own, and
  never in the model's code; a run that ends by itself is the same with it.
- **A run it stops** says so wherever its results are: "Stopped at 1,000 passes
  in trial 1, waiting for RESPONSE to run." The Execute tab also says why, as before
  a run, with **Add a limit…** and the setting. The trials that finished are its results,
  and everything recorded, the stopped trial too, can be stepped through.
  Learning that is stopped has no results, as a model half trained isn't one.

It doesn't count in compiled runs, which do their passes out of PsyNeuView's
sight, or in exact time; the limit on seconds (#681) still covers those.

What comes first overall: a stopping rule ends the trial even if a node never
ran; ordering conditions come before the model's arrows; a node's own condition
decides whether it runs on its turn.

## How it is built

| Part | File |
| --- | --- |
| The list of conditions, read from the installed PsyNeuLink, with the words for each | `backend/app/services/condition_catalog.py`, `GET /api/scheduling/conditions` |
| Each composition's schedule, read from the built model | `schedule_reader.py` (`schedules` in the model) |
| Changing one statement | `schedule_writer.py`, `schedule_source.py` |
| Counts from a run, from PsyNeuLink's own record | `run_counts.py` |
| Sentences | `frontend/src/utils/schedule.ts` |
| Contradictions, orders against arrows, conditions that can never be met | `frontend/src/utils/scheduleChecks.ts` |
| Putting a condition on a node, with the questions | `frontend/src/utils/placeCondition.ts` |
| Conditions in the Components panel: the items, where one can go and why not | `frontend/src/utils/conditionItems.ts`, `dropCondition.ts` |
| The form over the graph | `frontend/src/components/graph/ConditionPlacer.tsx` |
| The banner that says what to click, and where it and the form can lie | `frontend/src/components/graph/GraphBanner.tsx`, `frontend/src/utils/clearPlace.ts` |
| The limit on passes | `backend/app/services/pass_limit.py`; `frontend/src/components/common/StoppedNote.tsx` says a run was stopped |
| Whether a model can finish | `frontend/src/utils/scheduleChecks.ts`, `backend/app/services/never_finishes.py` (the same rules, held together by `scheduleCases.json`) |
| Why, in words, and what would fix it | `frontend/src/utils/scheduleWhy.ts`; each reason and fix is tried on real runs in `frontend/e2e/never-finishes-why.spec.ts` |
| The box that says so, its buttons, and the sign beside Run | `TroubleNote.tsx`, `Fixes.tsx` and `NeverFinishes.tsx` in `frontend/src/components/inspector/scheduling/` |
| The clocks on the graph, and where they go | `frontend/src/components/graph/ScheduleMarks.tsx`, `frontend/src/utils/scheduleMarkPlacement.ts` |
| The Inspect tab's sections | `frontend/src/components/inspector/scheduling/` |

A condition the list doesn't know is shown as its code.

A change is worked out from the schedule shown. When its turn comes
(`editModel` makes them one at a time) and the code has changed since, it is
refused and says so: it never overwrites the other change unsaid.

What a sentence or a warning says has to be what PsyNeuLink does.
`test_condition_catalog.py` runs each condition; `test_bundled_schedules.py`
holds the order shown against the order run, in the bundled models; `test_schedule_checks.py` runs
models with conflicts and conditions put together by chance, and
`scheduleChecks.test.ts` holds every warning against those runs.
