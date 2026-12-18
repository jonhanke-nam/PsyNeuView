# Labels: names for whole values

PsyNeuLink lets a model give a **name to a whole value** of a node: `'red'`
for `[1, 0]`, `'color naming'` for `[1, 0]` on the task input. These are
PsyNeuLink's own **labels**. PsyNeuView shows them, lets you edit them, and
lets you run a model by typing them.

To see them at work, open the example **Stroop With Labels** from
**File ▸ Open ▸ Demo Models → Examples** (the file is
`models/custom/stroop_with_labels.py`, which ships with the app). It opens
as your own copy, like a demo. It is a small Stroop model whose inputs and response all have
labels. It also names its ports and has element names, the two other kinds of
names a model can have; [Naming layers](design/naming-layers.md) compares the
three.

## What a label is

Labels live in the model's Python, as a parameter of the node:

```python
color_input = pnl.ProcessingMechanism(
    input_ports=[{pnl.NAME: 'COLOR', pnl.VARIABLE: [0, 0]}],
    params={pnl.INPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},
    name='color_input',
)

response = pnl.ProcessingMechanism(
    input_shapes=2,
    function=pnl.OneHot(mode=pnl.MAX_INDICATOR),
    output_ports=[{pnl.NAME: 'CHOICE'}],
    params={pnl.OUTPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},
    name='response',
)
```

- **Input labels** (`INPUT_LABELS_DICT`) work on the way in: a run may say
  `'red'` where it would say `[1, 0]`, and PsyNeuLink swaps the name for its
  value before the trial runs.
- **Output labels** (`OUTPUT_LABELS_DICT`) work on the way out: after a trial,
  a value that **equals** one of the vectors is reported by its name.

`{label: value}` given straight to the node applies to its first port (port 0),
the "shorthand". A node with several ports can give labels per port,
`{port name or number: {label: value}}`.

!!! note "An output label needs an exact match"
    PsyNeuLink matches an output value to a label only when they are equal (to
    within rounding). A graded value such as `[0.82, 0.18]` matches no label and
    is shown as just its numbers. That is why the example's `response` uses a
    one-hot function, whose value is always exactly `[1, 0]` or `[0, 1]`, while
    the graded `output` layer before it keeps the evidence.

## Where PsyNeuView shows them

- **Inspector.** Select a node: **Input labels** and **Output labels** list
  each port's labels, under the port's name and place (`COLOR first port`),
  as `red = [1, 0]`. Labels given to the node itself, not to a named port, go
  to its first port, as PsyNeuLink applies them; the tooltip says so.
- **Execution tab.** A node with one input port that the model names is shown with
  its port's name too (`color_input · COLOR`). Each input field takes a label
  as well as numbers. It suggests
  the port's labels as you type and shows the value beside the field,
  `= [1, 0]`. A word that is not one of the port's labels is flagged, and Run
  waits until it is fixed. While you are still typing a label (`co`, on the
  way to `color naming`), the field shows the labels it may become instead,
  and is flagged only when you pause or leave the field.
- **Results.** In each trial card and in the **Results table**, a value that
  matches an output label has the label beside it: `response [1, 0]  red`.
  The CSV export has a `label` column.
- **Run State** shows each node's values by element name when the model has
  them (see the [design note](design/naming-layers.md)), and, as the trial
  cards do, a value that matches an output label has the label beside it
  (`response [[1,0]]  red`). An input node shows the label its trial was
  given in the Execution tab (`task_input [[1,0]]  color naming`).
- **The value pills on the graph**, while you step through a run, show the
  same labels before the numbers: `red [[1,0]]` on `response`,
  `color naming [[1,0]]` on `task_input`. Hovering the pill says which kind
  of label it is. Only a value that equals a label's value shows it; a value
  near one shows just its numbers.
- **show_graph** is PsyNeuLink's own drawing; it does not draw labels.

## How to add or change a label

In the **Inspector**, under **Input labels** or **Output labels**:

- **+ Add label** adds one to that port: type the name and the value, such as
  `blue` and `[1, 1]`, then **Save**. A node with no labels yet shows
  **+ Input labels** / **+ Output labels** instead.
- **✎** renames a label or changes its value; **✕** removes it.

The value is checked against the port's size before anything is written (a
port of 2 numbers refuses `[1, 1, 0]`), and the model must still build. The
change is written into the model's Python as PsyNeuLink writes it, and is one
Undo step:

```python
params={pnl.INPUT_LABELS_DICT: {
    'red': [1, 0],
    'green': [0, 1],
    'blue': [1, 1],
}},
```

Output labels can be added on the first output port only, for now, because of
an upstream PsyNeuLink bug with output labels given per port.

## How runs use them

Run sends the label itself: `Composition.run(inputs={color_input: ['red',
'red'], task_input: ['color naming', 'color naming']})`, and PsyNeuLink turns
each label into its value. A run written in labels gives exactly the results of
the same run written in numbers. Learn takes label inputs the same way; its
targets are turned into numbers before they are sent, since PsyNeuLink requires
numeric targets.

A model may also declare its own inputs in labels, as the example's
`congruent_and_incongruent` does. The Execution tab offers it in its **From** menu
and opens with it, each label shown as its text with its value beside it
(#539). A Learning section training set must be written in numbers.

## How this stays accurate

- `backend/tests/test_stroop_with_labels.py`: the example loads with its
  labels, port names and element names, and a run by label equals the run in
  numbers, with `response` read as `red` or `green`.
- `frontend/e2e/stroop-with-labels.spec.ts` (in CI): open the example, type the
  trials as labels, run, and see each response as a label.
- The labels tests from #459: `backend/tests/test_value_labels*.py`,
  `test_output_labels_results.py`, `test_labels_writer.py`, and the
  `*-pnl-labels.spec.ts` end-to-end tests.
