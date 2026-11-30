# PsyNeuLink Model File
# Format Version: 1.0
# PsyNeuLink: 0.18.0.0
# Model: value_labels_learning

# A small learning model with PsyNeuLink value labels (#459).
# - colour takes its inputs as labels (the port-0 shorthand).
# - answer, the end of the learning pathway, has output labels: PsyNeuLink
#   says a learn() target may be one of them, but rejects it as "must be
#   numeric", so PsyNeuView turns a target label into its numbers first.

import psyneulink as pnl

# ==============================================================
# Mechanisms
# ==============================================================

colour = pnl.ProcessingMechanism(
    input_shapes=[3],
    params={
        pnl.INPUT_LABELS_DICT: {
            'red': [1, 0, 0],
            'green': [0, 1, 0],
            'blue': [0, 0, 1],
        },
    },
    name='colour'
)

answer = pnl.ProcessingMechanism(
    input_shapes=[2],
    function=pnl.Logistic(),
    params={
        pnl.OUTPUT_LABELS_DICT: {
            'warm': [1, 0],
            'cool': [0, 1],
        },
    },
    name='answer'
)

# ==============================================================
# Compositions
# ==============================================================

value_labels_learning = pnl.Composition(name='value_labels_learning')
value_labels_learning.add_backpropagation_learning_pathway(
    pathway=[colour, answer], learning_rate=0.5
)
