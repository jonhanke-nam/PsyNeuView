# Naming layers: port names, labels and element names

A design note (#534). A PsyNeuLink model can name its parts in three different
ways. They answer different questions, live in different places and have
different owners, and PsyNeuView shows all three. The example model
`models/custom/stroop_with_labels.py` uses all three on one model, so they can
be compared side by side.

Screenshots are referred to by number: they are the review sheet for #534,
`review-2026-12-01/labels-demo/NN-*.png` (kept with the meeting notes, not in
this repository).

## The three layers

| Layer | Names what | Example (the Stroop example) | Lives in | Owned by |
|---|---|---|---|---|
| **Port names** | a port | `COLOR`, `WORD`, `TASK` (input ports); `CHOICE` (`response`'s output port, instead of `RESULT`) | the model's Python: `input_ports=[{pnl.NAME: 'COLOR', ...}]` | PsyNeuLink |
| **Labels** | a whole value of a port | `'red'` = `[1, 0]`; `'color naming'` = `[1, 0]` | the model's Python: `params={pnl.INPUT_LABELS_DICT: ...}`, `pnl.OUTPUT_LABELS_DICT` | PsyNeuLink |
| **Element names** | each number inside a value | `color_input`: `red_ink`, `green_ink`; `response`: `say_red`, `say_green` | a side file beside the model, `stroop_with_labels.elements.yaml` | PsyNeuView |

Put another way, for `color_input` on a trial where the colour is red: the
port is `COLOR`, its value is `[1, 0]`, that value's label is `red`, and its two
elements are `red_ink = 1` and `green_ink = 0`.

- **Port names** are ordinary PsyNeuLink names. PsyNeuLink uses them (to look
  up ports, and as keys in labels given per port), and so does PsyNeuView.
- **Labels** are PsyNeuLink's. They change what a run accepts and what it
  reports: a run may say `'red'`, and a value equal to `[1, 0]` is reported as
  `'red'`. PsyNeuView reads and writes them in the Python, like any other
  parameter (#459).
- **Element names** are PsyNeuView's alone. PsyNeuLink never reads the side
  file; a model runs the same with or without it. They exist because a vector
  of numbers is hard to read without knowing what each position means.

## Where each one appears

| Where | Port names | Labels | Element names |
|---|---|---|---|
| **Inspect tab** (02–05) | **Ports** lists `COLOR`, `CHOICE`; the labels sections are headed by the port name | **Input labels** / **Output labels**: `red = [1, 0]` | **Ports** → `elements: red_ink green_ink` |
| **Execute tab inputs** (06–09) | not shown: fields are named by node (`color_input`) | typed into the field; `= [1, 0]` shown beside it; unknown words flagged | not shown |
| **Results**, trial cards and table (10, 11) | not shown | `response [1, 0]  red` | `color_input {red_ink:1, green_ink:0}` |
| **Run State** (12, 12b, 12c) | not shown | **not shown**: `response {say_red:1, say_green:0}` with no `red` | shown, as in results |
| **show_graph** (13) | not in the default drawing (its Node Structure option, which draws ports, was not tried) | not drawn | not drawn: it is PsyNeuLink's own drawing |
| **Editing** (14–18) | in the code | Inspect tab **+ Add label**, ✎, ✕; written into the Python (16, 17) | in the side file |

## The gaps

### Element names are not in PsyNeuLink

Element names live only in PsyNeuView's side file. So they are lost when a
model is shared without the side file, they can fall out of step with the
model (a layer resized in the code keeps its old list of names), and nothing in
PsyNeuLink can check them. The review also found that, in the app, they stop
being shown after a label is edited in the Inspect tab, until the model is opened
again (screenshot 19 against 10): a separate bug, drafted as a candidate issue.

### Output labels work on port 0 only (an upstream bug)

PsyNeuLink fails on output labels given per port unless each port has exactly
two labels. Until that is fixed upstream, PsyNeuView writes output labels as
the shorthand, which applies to the first output port only, and offers
**+ Add label** on port 0 alone. A node whose meaningful output is on another
port (a DDM's response time, say) cannot be labelled from PsyNeuView.

### Labels need an exact match: how should near matches show?

PsyNeuLink reports an output label only when the value equals the label's
vector, to within rounding (`np.allclose`). A graded layer almost never lands
exactly on `[1, 0]`, so its labels never show. In the review, labels `red` and
`green` were added to the graded `output` layer (18); after the run its values
were `[0.62, 0.38]`, `[0.82, 0.18]` and so on, and no label appeared (19, 20,
21b), while the one-hot `response` beside it read `red`. A value of
`[0.98, 0.02]` would show the same way: just its numbers, with nothing to say
it is very close to `red`.

That is accurate (PsyNeuLink itself says "no label"), and PsyNeuView's rule is
that what is displayed must be accurate. The question is whether to add
something beside it. Options:

1. **Leave it as it is** (today). Accurate and simple; the modeller makes the
   output one-hot, as the example does, if they want a label.
2. **Show the nearest label, marked as near**, e.g. `[0.98, 0.02]  ≈ red`, in
   a fainter style with a tooltip giving the distance. PsyNeuLink's own answer
   is kept distinct (`red` versus `≈ red`), so nothing claims a match that
   PsyNeuLink would not make. Needs a rule for "near" (a distance cut-off,
   or the label of the largest element) and for ties.
3. **Show the closest label only on request**, a per-node switch in the
   results ("show nearest label"), off by default.
4. **Ask upstream** for a tolerance on output labels in PsyNeuLink, so the
   answer stays PsyNeuLink's.

**Decided (2026-12-19, #541): option 3.** Each node with output labels has a
switch in the Inspect tab, under Output labels: "Show the nearest label (≈) for
other values", off by default and kept in the model's layout file
(`nearLabels`). With it on, a value that matches no label shows the nearest
one as `≈ red`, in a fainter, italic style, in the Run results, the per-trial
cards, Run State and the value pill. Its tooltip gives the distance and how it
is measured (Euclidean: the square root of the summed squared differences from
the label's value) and says it is not PsyNeuLink's label. There is no
distance cut-off: the nearest label always shows, and the distance says how
near it is. No hint is given for an exact match (PsyNeuLink's own label shows,
unchanged), for a value of a different length from the labels, or for a tie
between labels with different values (either name would claim more than the
numbers say); labels that stand for the same value show together, `≈ red /
warm`. With the switch off, the display is exactly what PsyNeuLink reports.
Option 4 is on the list of requests for PsyNeuLink's maintainers.

Option 2 or 3 can be done in PsyNeuView alone; option 4 would make it a
property of the model.

## Moving element names into PsyNeuLink

Options, roughly from least to most change upstream:

1. **Keep the side file** (today). No upstream change; the gaps above remain.
2. **A plain attribute PsyNeuLink carries but does not use**, set in the
   Python, so the names travel with the model. PsyNeuView reads and writes it
   as it does labels.
3. **A real PsyNeuLink parameter, checked against the port's size**, so a
   mismatch is an error rather than silent mislabelling. This is the sketch
   below.
4. **Derive element names from labels** where the labels are one-hot
   (`red` = `[1, 0]` means element 0 is "red"). Free for models like this one,
   but it only works for one-hot labels and conflates the two layers.

## Proposal: element names in PsyNeuLink (a sketch, not existing API)

```python
color_input = pnl.TransferMechanism(name="COLOR INPUT", input_shapes=2,
    input_element_names=["red", "green"],              # what each slot means
    input_labels={"red": [1, 0], "green": [0, 1]})     # existing: whole values

ddm = pnl.DDM(name="DECISION", output_ports=[
    {pnl.NAME: "DECISION_VARIABLE", pnl.ELEMENT_NAMES: ["evidence"]},
    {pnl.NAME: "RESPONSE_TIME",     pnl.ELEMENT_NAMES: ["seconds"]}])

response.output_port.element_names     # ["say_red", "say_green"]
response.output_port.value_by_name     # {"say_red": 0.98, "say_green": 0.02}
```

**Notes:**

- **Term:** `element_names` matches PsyNeuView today; `unit_names` may read
  better to modellers.
- **Length check:** PsyNeuLink should raise an error when the number of names
  doesn't match the port's size, so nothing is mislabelled silently.
- **2-D values:** may need `row_names` (PsyNeuView's `value_element_names`).
- **Metadata only:** execution is unchanged, so it's backward-compatible.
- **Effect on PsyNeuView:** it reads and writes these in the Python, as it does
  for labels (#506), and drops the `.elements.yaml` side file.

(In today's PsyNeuLink, labels are given as
`params={pnl.INPUT_LABELS_DICT: {...}}`, as in the example model.)

## Screenshots

01 loaded · 02–05 Inspect tab for `color_input`, `word_input`, `task_input`,
`response` · 06 Execute tab before typing · 07 typing a label · 08 inputs by label
· 09 an unknown label flagged · 10 results with `response` as a label · 11
Results table · 12, 12b, 12c Run State (inputs step, values, response step) ·
13 show_graph · 14 a value of the wrong size refused · 15 adding `blue` · 16
`blue` added · 17 the code it wrote · 18 output labels added to the graded
`output` layer · 19 a run with `blue` and the near matches · 20 Results table
· 21, 21b, 21c Run State after that run.
