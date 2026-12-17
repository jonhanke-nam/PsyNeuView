# PsyNeuLink Model File
# Format Version: 1.0
# Model: scheduling_basics
#
# For the "Scheduling: when each node runs" walkthrough (#770): three nodes in
# a line, and one condition. The evidence waits until the stimulus has run
# twice; the response runs after the evidence. A trial runs the stimulus
# twice, then the evidence, then the response, and ends when every node has run.

import psyneulink as pnl

stimulus = pnl.TransferMechanism(name='stimulus')
evidence = pnl.TransferMechanism(name='evidence')
response = pnl.TransferMechanism(name='response')

comp = pnl.Composition(name='scheduling_basics', pathways=[[stimulus, evidence, response]])

# Scheduling
comp.scheduler.add_condition(evidence, pnl.EveryNCalls(stimulus, 2))
