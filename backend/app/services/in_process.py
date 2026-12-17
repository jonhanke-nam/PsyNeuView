"""Running a person's model inside this process is for PsyNeuView's own tests (#817).

``load_and_introspect``, ``run_model``, ``learn_model`` and ``get_input_nodes``
can each run a model in the calling process (``use_sandbox=False``), which the
tests use to look at what was built. In the server, a model that ends its own
process or never finishes would take PsyNeuView with it, so the in-process way
is refused unless the tests switched it on (``tests/conftest.py``).
"""

import os

ENV = "PSYNEUVIEW_TESTS_RUN_MODELS_IN_PROCESS"


def require_tests() -> None:
    """Raise unless PsyNeuView's tests allowed models in this process."""
    if os.environ.get(ENV) != "1":
        raise RuntimeError("PsyNeuView runs models only in its model runner, a separate process (#817).")
