"""Marks the tests that take every bundled model through a whole export or conversion.

Together they take about 10 minutes on 4 cores, so CI runs them once, in the
job "backend pytest (every model)", which finds them by their import of this
file. To run them here: ``PSYNEUVIEW_EVERY_MODEL=1 pytest <file>``.
"""
import os

import pytest

in_its_own_job = pytest.mark.skipif(
    os.environ.get("PSYNEUVIEW_EVERY_MODEL") != "1",
    reason="every bundled model: runs in its own CI job, or with PSYNEUVIEW_EVERY_MODEL=1",
)
