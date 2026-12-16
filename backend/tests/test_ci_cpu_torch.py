"""CI's Linux jobs install CPU-only torch, never the CUDA wheels (#687).

PyPI's torch pulls about 2 GB of CUDA wheels on Linux (nvidia-*, cuda-*,
triton). CI's runners have no GPU, and a timeout downloading one of them failed
a release batch (#686). Every Linux job that installs the backend does it
through scripts/ci-install-backend.sh, which takes torch from PyTorch's CPU
index and fails if any nvidia-* package got in; the standard-pip job does the
same with pip. This checks the workflows say so, and that the helper reads the
lock correctly. Whether the install really is CPU-only is proven on CI, by the
script's own check.
"""
from __future__ import annotations

import importlib.util
import re
import tomllib
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
SCRIPT = ROOT / "scripts" / "ci-install-backend.sh"

_spec = importlib.util.spec_from_file_location("ci_cpu_torch", ROOT / "scripts" / "ci_cpu_torch.py")
ci_cpu_torch = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ci_cpu_torch)

# A step that installs the backend's Python packages.
INSTALLS_BACKEND = re.compile(r"^[^#\n]*(uv sync\b|ci-install-backend\.sh|PsyNeuLink\.git)", re.M)


def _install_jobs():
    for path in sorted(WORKFLOWS.glob("*.yml")):
        jobs = (yaml.safe_load(path.read_text()) or {}).get("jobs") or {}
        for name, job in jobs.items():
            runs = "\n".join(str(step.get("run", "")) for step in job.get("steps") or [])
            if INSTALLS_BACKEND.search(runs):
                yield pytest.param(str(job.get("runs-on", "")), runs, id=f"{path.name}:{name}")


JOBS = list(_install_jobs())
LINUX = [p for p in JOBS if "ubuntu" in p.values[0]]


def test_the_install_jobs_are_found():
    ids = {p.id for p in LINUX}
    assert {
        "backend-tests.yml:backend-tests",
        "backend-tests.yml:backend-tests-assistant-on",
        "backend-tests.yml:backend-tests-314",
        "e2e.yml:shard",
        "tutorials.yml:tutorials",
        "backend-tests-pip.yml:pip-tests",
    } <= ids, ids
    # The macOS job installs straight from the lock: macOS torch has no CUDA.
    assert "backend-tests.yml:macos-torch-runs" in {p.id for p in JOBS} - ids


@pytest.mark.parametrize(("runs_on", "runs"), LINUX)
def test_linux_jobs_install_cpu_only_torch(runs_on, runs):
    if "ci-install-backend.sh" in runs:
        assert not re.search(r"^[^#\n]*uv sync\b", runs, re.M), "install through the script only"
    else:
        # The standard-pip job: PyTorch's CPU index, and its own no-CUDA check.
        assert "--extra-index-url https://download.pytorch.org/whl/cpu" in runs
        assert "grep -iE '^nvidia-'" in runs and "torch.version.cuda is None" in runs


def test_the_install_script_fails_on_cuda_packages():
    text = SCRIPT.read_text()
    assert "grep -iE '^nvidia-'" in text and "exit 1" in text
    assert "torch.version.cuda is None" in text
    assert "--index-url https://download.pytorch.org/whl/cpu" in text


def test_the_helper_leaves_out_torch_and_every_cuda_package_in_the_lock():
    packages = tomllib.loads((ROOT / "backend" / "uv.lock").read_text())["package"]
    flags = ci_cpu_torch.skip_flags(packages).split()
    skipped = set(flags[1::2])
    assert set(flags[0::2]) == {"--no-install-package"}
    assert "torch" in skipped
    names = {p["name"] for p in packages}
    assert {n for n in names if n.startswith("nvidia-")} <= skipped
    # Nothing the backend needs without a GPU: only torch reaches these.
    for p in packages:
        if p["name"] in skipped or p["name"] == "psyneulink":
            continue
        deps = {d["name"] for d in p.get("dependencies", [])}
        for extra in (p.get("optional-dependencies") or {}).values():
            deps |= {d["name"] for d in extra}
        if p["name"] == "psyneuview":
            deps.discard("torch")  # we import it, so we list it (#789); the script installs it CPU-only
        assert not deps & skipped, f"{p['name']} needs {deps & skipped}"
    (torch,) = [p for p in packages if p["name"] == "torch"]
    assert ci_cpu_torch.main(["", "torch-spec"]) == 0
    assert ci_cpu_torch.torch_version(packages) == torch["version"]
