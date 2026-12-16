"""Every package the backend imports is listed in pyproject.toml (#789).

``httpx`` was imported but not listed. It came along with another package
until that package's newest version stopped bringing it, and then a fresh pip
install could no longer check for a newer PsyNeuLink. A package another one
brings in today can go the same way, so each one we import is listed.
"""

import ast
import re
import sys
import tomllib
from importlib.metadata import packages_distributions
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]

# The folder itself, and the modules the sandbox worker loads from
# app/services by bare name (it runs as a script there).
OURS = {"app", "tests"} | {p.stem for d in ("app/services", "tests") for p in (BACKEND / d).glob("*.py")}


def _normal(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _listed(*extras: str) -> set[str]:
    project = tomllib.loads((BACKEND / "pyproject.toml").read_text())["project"]
    lines = list(project["dependencies"])
    for extra in extras:
        lines += project["optional-dependencies"][extra]
    return {_normal(re.match(r"[A-Za-z0-9._-]+", line).group()) for line in lines}


def third_party_imports(source: str) -> dict[str, int]:
    """Top-level names ``source`` imports, at any depth, that are neither
    Python's own nor ours, with the line of the first import."""
    found: dict[str, int] = {}
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            names = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom) and not node.level:
            names = [node.module]
        else:
            continue
        for name in (n.split(".")[0] for n in names):
            if name not in sys.stdlib_module_names and name not in OURS:
                found.setdefault(name, node.lineno)
    return found


def unlisted(files, listed: set[str], installed=None) -> list[str]:
    """"file:line imports X" for each import of a package not in ``listed``."""
    # Import names and package names differ (yaml is PyYAML). A package that
    # isn't installed is looked up by its import name.
    installed = packages_distributions() if installed is None else installed
    problems = []
    for path in files:
        for name, line in third_party_imports(path.read_text(encoding="utf-8")).items():
            packages = {_normal(p) for p in installed.get(name, [name])}
            if not packages & listed:
                problems.append(f"{path.name}:{line} imports {name} (package: {', '.join(sorted(packages))})")
    return sorted(problems)


@pytest.mark.parametrize("folder, extras, pattern", [
    ("app", (), "**/*.py"),
    ("tests", ("dev",), "*.py"),  # tests/fixtures holds models, some broken on purpose
])
def test_every_imported_package_is_listed(folder, extras, pattern):
    files = sorted((BACKEND / folder).glob(pattern))
    assert len(files) > 20
    problems = unlisted(files, _listed(*extras))
    assert not problems, "Not listed in backend/pyproject.toml:\n  " + "\n  ".join(problems)


def test_an_unlisted_import_is_found(tmp_path):
    """Also inside a function and a try, installed or not."""
    f = tmp_path / "m.py"
    f.write_text("import os\ntry:\n    import yaml\nexcept ImportError:\n    pass\n"
                 "def g():\n    import httpx.auth\n    from .x import y\n")
    installed = {"yaml": ["PyYAML"]}
    assert unlisted([f], {"pyyaml", "httpx"}, installed) == []
    assert unlisted([f], {"pyyaml"}, installed) == ["m.py:7 imports httpx (package: httpx)"]
    assert unlisted([f], {"httpx"}, installed) == ["m.py:3 imports yaml (package: pyyaml)"]
