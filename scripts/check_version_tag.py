#!/usr/bin/env python3
"""Check that a release tag agrees with the version PsyNeuView declares (#491).

The version lives as a literal in two places, ``backend/pyproject.toml`` and
``backend/app/__init__.py`` (see the workflow ``version-matches-tag.yml`` for
why it cannot be derived). This script compares both with a tag.

A release candidate is tagged ``v0.6.18-rc2`` while the code still says
``0.6.18``: candidates are builds of the version they lead up to. So a trailing
``-rcN`` is dropped before comparing, and a candidate must match its base
version. A final tag (``v0.6.18``) must match exactly.

Usage::

    python3 scripts/check_version_tag.py v0.6.18-rc2 [--root REPO_ROOT]

Exits 0 when both files agree with the tag, 1 otherwise (with a GitHub
``::error::`` line per mismatch), 2 when a version cannot be read.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

_RC_SUFFIX = re.compile(r"-rc\d+$")


def base_version(tag: str) -> str:
    """The version a tag stands for: no leading ``v``, no trailing ``-rcN``."""
    tag = tag.strip()
    if tag.startswith("v"):
        tag = tag[1:]
    return _RC_SUFFIX.sub("", tag)


def tag_matches(tag: str, declared: str) -> bool:
    """True when ``declared`` is the version ``tag`` releases (or leads up to)."""
    return bool(declared) and base_version(tag) == declared.strip()


def read_pyproject_version(root: Path) -> str:
    text = (root / "backend" / "pyproject.toml").read_text()
    m = re.search(r'^version\s*=\s*"([^"]+)"', text, re.M)
    return m.group(1) if m else ""


def read_init_version(root: Path) -> str:
    text = (root / "backend" / "app" / "__init__.py").read_text()
    m = re.search(r'__version__\s*=\s*"([^"]+)"', text)
    return m.group(1) if m else ""


SOURCES = (
    (
        "backend/pyproject.toml",
        read_pyproject_version,
        "Settings and About report the pyproject value, so they would show "
        "the wrong version.",
    ),
    (
        "backend/app/__init__.py",
        read_init_version,
        "That value is what gets reported when the backend runs from source "
        "rather than an installed distribution.",
    ),
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tag", help="the tag, e.g. v0.6.18 or v0.6.18-rc2")
    parser.add_argument(
        "--root", type=Path, default=Path(__file__).resolve().parents[1],
        help="repository root (default: this script's repository)",
    )
    args = parser.parse_args(argv)

    expected = base_version(args.tag)
    print(f"tag:       {args.tag}")
    if expected != args.tag.lstrip("v"):
        print(f"compares:  {expected} (a release candidate of it)")
    status = 0
    for name, reader, why in SOURCES:
        declared = reader(args.root)
        print(f"{name}: {declared or '(not found)'}")
        if not declared:
            print(f"::error::Could not read a version from {name}.")
            status = max(status, 2)
        elif not tag_matches(args.tag, declared):
            print(
                f"::error::{name} says {declared} but this tag is "
                f"{args.tag.lstrip('v')} (needs {expected}). {why}"
            )
            status = max(status, 1)
    if status == 0:
        print("They agree.")
    return status


if __name__ == "__main__":
    sys.exit(main())
