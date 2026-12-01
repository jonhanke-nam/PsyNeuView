# PsyNeuLink Model File
# Format Version: 1.0
# PsyNeuLink: 0.18.0.0
# Model: stroop_with_labels

"""A small Stroop model that uses PsyNeuLink labels (#534).

Purpose: a clear, runnable example of PsyNeuLink's own input and output
labels, so PsyNeuView's labels support (#459) can be seen working.
Status: runnable end-to-end; deterministic; a run takes a few milliseconds.
Origin: added at the owner's request, in the style of the Cohen-Huston
Stroop model (Cohen, Dunbar and McClelland, 1990).

What labels are
---------------
A label is a name for a whole value. ``params={pnl.INPUT_LABELS_DICT:
{'red': [1, 0], 'green': [0, 1]}}`` lets a run say ``'red'`` where it would
otherwise say ``[1, 0]``; PsyNeuLink swaps the name for its vector before
the trial runs. ``pnl.OUTPUT_LABELS_DICT`` works the other way: after a
trial, a value that equals one of the vectors is reported by its name.

Here
----
- ``color_input`` and ``word_input`` take 'red' or 'green';
- ``task_input`` takes 'color naming' or 'word reading';
- ``response`` reports 'red' or 'green'.

Three kinds of names, side by side
----------------------------------
This model also shows the two other ways a model's parts get names, so all
three can be compared on one model (see docs/design/naming-layers.md):

- port names (PsyNeuLink, in this file): the input ports are called COLOR,
  WORD and TASK, and ``response``'s output port is CHOICE, instead of the
  default InputPort-0 and RESULT;
- labels (PsyNeuLink, in this file): a name for a whole value, as above;
- element names (PsyNeuView, in the side file
  ``stroop_with_labels.elements.yaml``): a name for each number in a value,
  such as red_ink and green_ink for ``color_input``'s two units. PsyNeuLink
  never sees these.

An output label is matched only when the value equals its vector (to
within rounding), so ``response`` picks the winner of ``output`` with a
one-hot function: its value is always exactly [1, 0] or [0, 1]. ``output``
keeps the graded evidence, where the cost of an incongruent word shows.

The word pathway is stronger than the colour pathway (word reading is
more practised), and the task input turns on one pathway's hidden layer.
"""

import psyneulink as pnl
import numpy as np

# ===========================================================
# Mechanisms
# ===========================================================

# Inputs, each with labels for its two values
color_input = pnl.ProcessingMechanism(
    input_ports=[{pnl.NAME: 'COLOR', pnl.VARIABLE: [0, 0]}],
    params={pnl.INPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},
    name='color_input',
)

word_input = pnl.ProcessingMechanism(
    input_ports=[{pnl.NAME: 'WORD', pnl.VARIABLE: [0, 0]}],
    params={pnl.INPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},
    name='word_input',
)

task_input = pnl.ProcessingMechanism(
    input_ports=[{pnl.NAME: 'TASK', pnl.VARIABLE: [0, 0]}],
    params={pnl.INPUT_LABELS_DICT: {'color naming': [1, 0], 'word reading': [0, 1]}},
    name='task_input',
)

# Hidden layers: off (bias -4) unless their task turns them on
color_hidden = pnl.TransferMechanism(
    input_shapes=2,
    function=pnl.Logistic(bias=-4),
    name='color_hidden',
)

word_hidden = pnl.TransferMechanism(
    input_shapes=2,
    function=pnl.Logistic(bias=-4),
    name='word_hidden',
)

# Graded evidence for each response
output = pnl.TransferMechanism(
    input_shapes=2,
    function=pnl.Logistic(),
    name='output',
)

# The winning response, reported by its label
response = pnl.ProcessingMechanism(
    input_shapes=2,
    function=pnl.OneHot(mode=pnl.MAX_INDICATOR),
    output_ports=[{pnl.NAME: 'CHOICE'}],
    params={pnl.OUTPUT_LABELS_DICT: {'red': [1, 0], 'green': [0, 1]}},
    name='response',
)

# ===========================================================
# Projections (hand-set weights)
# ===========================================================

color_input_to_hidden = pnl.MappingProjection(
    sender=color_input,
    receiver=color_hidden,
    matrix=np.array([[2.2, -2.2], [-2.2, 2.2]]),
    name='color_input_to_hidden',
)

word_input_to_hidden = pnl.MappingProjection(
    sender=word_input,
    receiver=word_hidden,
    matrix=np.array([[2.6, -2.6], [-2.6, 2.6]]),
    name='word_input_to_hidden',
)

task_to_color = pnl.MappingProjection(
    sender=task_input,
    receiver=color_hidden,
    matrix=np.array([[4, 4], [0, 0]]),
    name='task_to_color',
)

task_to_word = pnl.MappingProjection(
    sender=task_input,
    receiver=word_hidden,
    matrix=np.array([[0, 0], [4, 4]]),
    name='task_to_word',
)

color_hidden_to_output = pnl.MappingProjection(
    sender=color_hidden,
    receiver=output,
    matrix=np.array([[1.3, -1.3], [-1.3, 1.3]]),
    name='color_hidden_to_output',
)

word_hidden_to_output = pnl.MappingProjection(
    sender=word_hidden,
    receiver=output,
    matrix=np.array([[2.5, -2.5], [-2.5, 2.5]]),
    name='word_hidden_to_output',
)

output_to_response = pnl.MappingProjection(
    sender=output,
    receiver=response,
    name='output_to_response',
)

# ===========================================================
# Composition
# ===========================================================

stroop_with_labels = pnl.Composition(name='stroop_with_labels')

stroop_with_labels.add_node(color_input)
stroop_with_labels.add_node(word_input)
stroop_with_labels.add_node(task_input)
stroop_with_labels.add_node(color_hidden)
stroop_with_labels.add_node(word_hidden)
stroop_with_labels.add_node(output)
stroop_with_labels.add_node(response)

stroop_with_labels.add_projection(color_input_to_hidden)
stroop_with_labels.add_projection(word_input_to_hidden)
stroop_with_labels.add_projection(task_to_color)
stroop_with_labels.add_projection(task_to_word)
stroop_with_labels.add_projection(color_hidden_to_output)
stroop_with_labels.add_projection(word_hidden_to_output)
stroop_with_labels.add_projection(output_to_response)

# ===========================================================
# Inputs, written with labels
# ===========================================================

# Four trials: name the colour of a congruent and an incongruent word,
# then read a congruent and an incongruent word.
congruent_and_incongruent = {
    color_input: ['red', 'red', 'green', 'red'],
    word_input: ['red', 'green', 'green', 'green'],
    task_input: ['color naming', 'color naming', 'word reading', 'word reading'],
}
