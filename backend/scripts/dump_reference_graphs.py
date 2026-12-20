"""Write each reference model's graph, as /model/load gives it, for the
frontend's layout tests (frontend/src/utils/__fixtures__/referenceGraphs).

Run from backend/ after a reference model or the introspector changes:

    PYTHONPATH=. .venv/bin/python scripts/dump_reference_graphs.py

Each model is run from a copy, so nothing beside the shipped files is
written. Parameters, functions' settings and diagnostics are left out: the
layout doesn't read them, and they make up most of the size.
"""

import glob
import json
import os
import shutil
import sys
import tempfile
from pathlib import Path

from app.services.introspector import load_and_introspect

HERE = Path(__file__).resolve().parent.parent
MODELS = HERE / "reference_models"
OUT = HERE.parent / "frontend" / "src" / "utils" / "__fixtures__" / "referenceGraphs"
DROP = {"params", "inputSets", "captured_warnings", "diagnostics", "lineMap",
        "os_sandbox_applied", "warnings", "header", "parameterPorts"}


def trim(v):
    if isinstance(v, dict):
        return {k: trim(x) for k, x in v.items() if k not in DROP}
    if isinstance(v, list):
        return [trim(x) for x in v]
    return v


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    failed = 0
    with tempfile.TemporaryDirectory() as tmp:
        for src in sorted(glob.glob(str(MODELS / "*.py"))):
            name = os.path.basename(src)[:-3]
            copy = os.path.join(tmp, f"{name}.py")
            shutil.copy(src, copy)
            try:
                model = load_and_introspect(copy, show_graph=True)
            except Exception as e:  # report and go on to the next model
                print(f"FAIL {name}: {e!r}", file=sys.stderr)
                failed += 1
                continue
            with open(OUT / f"{name}.json", "w") as f:
                json.dump(trim(model), f, separators=(",", ":"), sort_keys=True, default=str)
            print(f"wrote {name}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
