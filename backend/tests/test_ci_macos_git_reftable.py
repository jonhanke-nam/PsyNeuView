"""A macOS CI job that installs PsyNeuLink from git uses reftable first.

PsyNeuLink has branches whose names differ only in case
(``models/EGO/testing`` and ``models/ego/testing``). When uv fetches all of
its branches, git 2.52+ on a Mac's case-insensitive disk fails unless the repo
stores refs as "reftable". A macOS job must set
``init.defaultRefFormat reftable`` in a step before the one that installs
PsyNeuLink from git, or it fails the way #549's macOS job did. Since #790 the
macOS job installs PsyNeuLink's release from PyPI, so no job needs it today.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"

FETCHES_PNL = re.compile(r"git\+https://github\.com/[^/\s]+/PsyNeuLink", re.I)
SETS_REFTABLE = re.compile(r"git config --global init\.defaultRefFormat reftable")


def _macos_jobs():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        jobs = (yaml.safe_load(path.read_text()) or {}).get("jobs") or {}
        for name, job in jobs.items():
            if "macos" in str(job.get("runs-on", "")).lower():
                runs = [str(step.get("run", "")) for step in job.get("steps") or []]
                yield pytest.param(runs, id=f"{path.name}:{name}")


JOBS = list(_macos_jobs())


def fetches_without_reftable(runs: list[str]) -> bool:
    first_fetch = next((i for i, r in enumerate(runs) if FETCHES_PNL.search(r)), None)
    return first_fetch is not None and not any(SETS_REFTABLE.search(r) for r in runs[:first_fetch])


def test_the_macos_jobs_are_found():
    """The search finds the macOS PyTorch job, so the check below means something."""
    assert "backend-tests.yml:macos-torch-runs" in {p.id for p in JOBS}


def test_a_fetch_without_reftable_is_caught():
    fetch = "uv pip install git+https://github.com/PrincetonUniversity/PsyNeuLink.git@devel"
    config = "git config --global init.defaultRefFormat reftable"
    assert fetches_without_reftable([fetch]) and fetches_without_reftable([fetch, config])
    assert not fetches_without_reftable([config, fetch])


@pytest.mark.parametrize("runs", JOBS)
def test_reftable_is_set_before_psyneulink_is_fetched(runs):
    assert not fetches_without_reftable(runs), (
        "this macOS job installs PsyNeuLink from git without first running "
        "`git config --global init.defaultRefFormat reftable`"
    )
