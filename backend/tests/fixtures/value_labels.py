# PsyNeuLink Model File
# Format Version: 1.0
# PsyNeuLink: 0.18.0.0
# Model: value_labels

# A small model with PsyNeuLink value labels (#459).
# - color_input uses the port-0 shorthand: {label: value} for its only
#   input port, and output labels the same way.
# - task_demand has two input ports with labels per port, one keyed by the
#   port's name and one by its index.
# - response has no labels.
# - colour_name has output labels (the port-0 shorthand), so a run's results
#   read by label: red and warm both stand for [1, 0, 0] (an ambiguous
#   match), and [0, 0, 1] matches none of them.

import psyneulink as pnl

# ==============================================================
# Mechanisms
# ==============================================================

color_input = pnl.TransferMechanism(
    input_shapes=[3],
    function=pnl.Linear(),
    params={
        pnl.INPUT_LABELS_DICT: {
            'red': [1, 0, 0],
            'green': [0, 1, 0],
            'blue': [0, 0, 1],
        },
        pnl.OUTPUT_LABELS_DICT: {
            'red': [1, 0, 0],
            'green': [0, 1, 0],
        },
    },
    name='color_input'
)

task_demand = pnl.ProcessingMechanism(
    input_ports=[
        {pnl.NAME: 'RED_task', pnl.VARIABLE: [0, 0]},
        {pnl.NAME: 'WORD_task', pnl.VARIABLE: [0]},
    ],
    params={
        pnl.INPUT_LABELS_DICT: {
            'RED_task': {'name_colour': [1, 0], 'name_word': [0, 1]},
            1: {'on': [1], 'off': [0]},
        },
    },
    name='task_demand'
)

response = pnl.TransferMechanism(
    input_shapes=[3],
    function=pnl.Linear(),
    name='response'
)

colour_name = pnl.TransferMechanism(
    input_shapes=[3],
    function=pnl.Linear(),
    params={
        pnl.OUTPUT_LABELS_DICT: {
            'red': [1, 0, 0],
            'warm': [1, 0, 0],
            'green': [0, 1, 0],
        },
    },
    name='colour_name'
)

# ==============================================================
# Projections
# ==============================================================

color_to_response = pnl.MappingProjection(
    sender=color_input,
    receiver=response,
    name='color_to_response'
)

response_to_colour_name = pnl.MappingProjection(
    sender=response,
    receiver=colour_name,
    name='response_to_colour_name'
)

# ==============================================================
# Compositions
# ==============================================================

value_labels = pnl.Composition(name='value_labels')
value_labels.add_node(color_input)
value_labels.add_node(task_demand)
value_labels.add_node(response)
value_labels.add_projection(color_to_response, color_input, response)
value_labels.add_node(colour_name)
value_labels.add_projection(response_to_colour_name, response, colour_name)
