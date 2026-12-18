# Trials and trial sets

A **trial** is one go of the model: one input for each of its input nodes.
A run is a list of trials. A **trial set** is a list of trials kept under a
name, so you can run the same trials again, share them, and pick between
several.

PsyNeuView keeps trial sets **in your model's code**, as ordinary Python
dictionaries in the shapes PsyNeuLink already takes. There is no separate
file and no new format: the code stays the one place your model lives, and
the same sets work when you run the file outside PsyNeuView.
([#673](https://github.com/jonhanke-nam/PsyNeuView/issues/673))

## A trial set for the Execution tab

A Run set is a dictionary in the shape `Composition.run` takes: each input
node, then its list of trials.

```python
congruent = {
    color_input: ["red", "green"],      # a label stands for its numbers
    word_input: [[1, 0], [0, 1]],       # or the numbers themselves
    task_input: ["color naming", "color naming"],
}

# The same set, outside PsyNeuView:
stroop.run(inputs=congruent)
```

- Each node's list has one entry per trial, and every node has the same
  number of trials.
- An entry is the node's numbers (`[1, 0]`; a single number for a node of
  size 1), or one of the node's [labels](labels.md).
- A node with several input ports takes one entry per port in each trial:
  `[[1, 0], [0.5]]`.

## A trial set for the Learning section

A Learn set is a dictionary in the shape `Composition.learn` takes: the
inputs, the targets, and, if you like, how many epochs to train.

```python
xor_gate = {
    "inputs": {
        input_layer: [[0, 0], [0, 1], [1, 0], [1, 1]],
    },
    "targets": {
        output_layer: [[0], [1], [1], [0]],
    },
    "epochs": 500,
}

# Outside PsyNeuView:
network.learn(**xor_gate)
```

Leave out `"targets"` for a model that learns without them (Hebbian
learning, for example).

## Choosing a set

The top of the Run and Learning sections has a **Trial set** selector. It lists
every set in the code for the composition you're using, and **Typed trials
(not saved)**: the trials as they are in the tab.

- Choosing a set fills the tab with its trials.
- Changing a trial (typing, adding or removing one, pasting) makes them
  typed trials: they are no longer the set's. The set in the code is
  unchanged until you save.
- A set of more than 100 trials isn't filled in when the model opens (it
  could be a whole experiment); choose it when you want it.

A dictionary isn't listed when it doesn't give every input node the same
number of trials, or names something that isn't one of the composition's
nodes.

## Making and changing sets: the Set ▾ menu

Beside the selector, **Set ▾** writes trial sets into your code. Each is one
change to the code, so **Undo** (⌘Z) takes it back.

| Item | What it does |
|---|---|
| **New set…** | Writes a set of one trial, every input 0, to fill in. |
| **Save these trials as a set…** | Writes the trials in the tab into the code under a name you choose. The Learning section writes its inputs, targets and epochs. |
| **Duplicate…** | Copies the chosen set under a new name, just after it in the code. |
| **Rename…** | Renames the chosen set, and every use of it in the code. |
| **Delete** | Removes the chosen set from the code. Its trials stay in the tab as typed trials. A set the code still uses (say, in `comp.run(inputs=…)`) isn't deleted; you're told the line. |
| **Import trials from a file…** | Reads a CSV, YAML or JSON file; see below. |
| **Export as CSV** / **Export as YAML** | Saves the chosen set, or the typed trials, as a file. |

A name must be a Python name: letters, digits and `_`, not starting with a
digit, and not a name the code already uses. A name starting with `_` would
hide the set from the tabs, so it isn't allowed.

A new set goes after the composition is built (it names the composition's
nodes, so they must exist by then), before any `if __name__ == "__main__":`
block. Large sets are written compactly, a few trials to a line. After every
change PsyNeuView checks that the model still builds; if it doesn't, the
code is put back as it was and you're told why.

## Importing trials from a file

**Set ▾ → Import trials from a file…** reads trials from a file. In the Mac
app it opens the Mac's own file picker. Before anything changes you see a
preview: the trials by node, or, when something is wrong, the file's rows
with each problem marked by its row and column. Then you choose:

- **Load into the Execution tab** (or Learning section): the trials become the tab's
  typed trials. Nothing is written into the code.
- **Save as a set in the code**: the trials are written as a set, named as
  you choose.

### CSV

The first row names the columns; each row after it is one trial.

```text
color_input,word_input,task_input
red,red,color naming
green,"[1, 0]",color naming
```

- A column is named by an input node's name.
- A cell is a number, a list of numbers in brackets (`"[1, 0]"`, in quotes
  because of the comma), or one of the node's labels.
- Or spread a node's numbers across columns, one number each, counted from
  0: `word_input[0],word_input[1]`.
- A node with several input ports has a column per port, named
  `node[port]` (the port's name, or its number counted from 0), or one per
  number, `node[port][0]`.
- For the Learning section, add a column for each target, named by its output node.
  Learn takes numbers; a label is read as its numbers.

Tab-separated files (`.tsv`) work the same way.

### YAML and JSON

The same shapes as in the code, with node names as text:

```yaml
color_input: [red, green]
word_input:
  - [1, 0]
  - [0, 1]
task_input: [color naming, color naming]
```

```json
{"inputs": {"input_layer": [[0, 0], [0, 1]]},
 "targets": {"output_layer": [[0], [1]]},
 "epochs": 500}
```

**Export as YAML** and **Export as CSV** write these same shapes, so an
exported file imports again unchanged.

## In the Inspector

Select an input node and the Inspector's **Trial sets** card lists the sets
that give it values, with how many trials each. **Open in the Execution tab** (or
the Learning section, for a training set) shows that tab with the set chosen.

## Results and changed trials

The results in the Execution tab are from the trials that ran. If you choose
another set, or change a trial, after a run, the results are dimmed and
marked out of date, as they are when you edit the model's code. **Run
again** runs the trials shown; putting the same trials back makes the
results current again.
