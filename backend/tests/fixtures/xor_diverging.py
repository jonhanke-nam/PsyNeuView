# PsyNeuLink Model File
# Format Version: 1.0
# Model: xor_comp

import psyneulink as pnl
import numpy as np

# ===========================================================
# XOR by backpropagation with a Linear output (#683). The output
# is not squashed, so a learning rate that is far too large makes
# the weights, and the loss, grow without limit: training diverges
# to an infinite loss within a few epochs. A test fixture for the
# Learn tab's "Training diverged" message.
# ===========================================================

rng = np.random.default_rng(1)

input = pnl.ProcessingMechanism(name='Input', default_variable=np.zeros(2))
hidden = pnl.ProcessingMechanism(name='Hidden', default_variable=np.zeros(10), function=pnl.Logistic())
output = pnl.ProcessingMechanism(name='Output', default_variable=np.zeros(1), function=pnl.Linear())
input_weights = pnl.MappingProjection(name='Input Weights', matrix=rng.random((2, 10)))
output_weights = pnl.MappingProjection(name='Output Weights', matrix=rng.random((10, 1)))

xor_comp = pnl.Composition(name='XOR Composition')
learning_components = xor_comp.add_backpropagation_learning_pathway(
    pathway=[input, input_weights, hidden, output_weights, output])

xor_training = {
    "inputs": {input: [[0, 0], [0, 1], [1, 0], [1, 1]]},
    "targets": {output: [[0], [1], [1], [0]]},
    "epochs": 20,
}
