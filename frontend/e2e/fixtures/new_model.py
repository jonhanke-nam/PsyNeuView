# PsyNeuLink Model File
# Format Version: 1.0
# PsyNeuLink: 0.20.2.0
# Model: new_model

import psyneulink as pnl

# ==============================================================
# Mechanisms
# ==============================================================

input_node = pnl.TransferMechanism(
    input_shapes=[1],
    function=pnl.Linear(),
    name='input_node'
)

output_node = pnl.TransferMechanism(
    input_shapes=[1],
    function=pnl.Linear(),
    name='output_node'
)

# ==============================================================
# Projections
# ==============================================================

input_to_output = pnl.MappingProjection(
    sender=input_node,
    receiver=output_node,
    name='input_to_output'
)

# ==============================================================
# Compositions
# ==============================================================

new_model = pnl.Composition(name='new_model')
new_model.add_node(input_node)
new_model.add_node(output_node)
new_model.add_projection(input_to_output)
