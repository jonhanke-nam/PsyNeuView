#!/usr/bin/env python3
"""Print the PsyNeuLink version in backend/uv.lock: the one CI tests and the
container image installs (#790).

    python3 scripts/locked_psyneulink.py [path/to/uv.lock]

To move it: cd backend && uv lock --upgrade-package psyneulink
"""

import sys
import tomllib
from pathlib import Path

LOCK = Path(__file__).resolve().parents[1] / "backend" / "uv.lock"


def locked_version(lock: Path = LOCK) -> str:
    packages = tomllib.loads(Path(lock).read_text())["package"]
    (version,) = {p["version"] for p in packages if p["name"] == "psyneulink"}
    return version


if __name__ == "__main__":
    print(locked_version(Path(sys.argv[1]) if len(sys.argv) > 1 else LOCK))
