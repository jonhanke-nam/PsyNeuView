"""Every macOS CI job that installs PsyNeuLink from git uses reftable first.

PsyNeuLink has branches whose names differ only in case
(``models/EGO/testing`` and ``models/ego/testing``). When uv fetches all of
its branches, git 2.52+ on a Mac's case-insensitive disk fails unless the repo
stores refs as "reftable". A macOS job must set
``init.defaultRefFormat reftable`` in a step before the one that installs
PsyNeuLink from git, or it fails the way #549's macOS job did.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest
import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"

FETCHES_PNL = re.compile(r"git\+https://github\.com/[^/\s]+/PsyNeuLink", re.I)
SETS_REFTABLE = re.compile(r"git config --global init\.defaultRefFormat reftable")


def _macos_jobs_fetching_pnl():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        jobs = (yaml.safe_load(path.read_text()) or {}).get("jobs") or {}
        for name, job in jobs.items():
            if "macos" not in str(job.get("runs-on", "")).lower():
                continue
            runs = [str(step.get("run", "")) for step in job.get("steps") or []]
            if any(FETCHES_PNL.search(r) for r in runs):
                yield pytest.param(runs, id=f"{path.name}:{name}")


JOBS = list(_macos_jobs_fetching_pnl())


def test_the_macos_jobs_are_found():
    """The search finds the macOS PyTorch job, so the check below means something."""
    assert "backend-tests.yml:macos-torch-runs" in {p.id for p in JOBS}


@pytest.mark.parametrize("runs", JOBS)
def test_reftable_is_set_before_psyneulink_is_fetched(runs):
    first_fetch = next(i for i, r in enumerate(runs) if FETCHES_PNL.search(r))
    assert any(SETS_REFTABLE.search(r) for r in runs[:first_fetch]), (
        "this macOS job installs PsyNeuLink from git without first running "
        "`git config --global init.defaultRefFormat reftable`"
    )
