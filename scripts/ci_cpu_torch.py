#!/usr/bin/env python3
"""CPU-only torch for CI's Linux jobs (#687).

backend/uv.lock holds PyPI's torch, which on Linux pulls several GB of CUDA
libraries (nvidia-*, cuda-*, triton). CI's runners have no GPU, so the Linux
jobs install everything else from the lock and torch from PyTorch's CPU index
instead, at the lock's version. The lock itself is unchanged: users and the
macOS app (which never had CUDA) install exactly what they did before.

    python3 scripts/ci_cpu_torch.py skip-flags   # uv sync flags that leave out torch and CUDA
    python3 scripts/ci_cpu_torch.py torch-spec   # e.g. torch==2.13.0+cpu
    python3 scripts/ci_cpu_torch.py sizes        # download size from the lock, before and after

Used by scripts/ci-install-backend.sh. Reads the lock only; needs Python 3.11+.
"""
from __future__ import annotations

import re
import sys
import tomllib
from pathlib import Path

LOCK = Path(__file__).resolve().parents[1] / "backend" / "uv.lock"
CPU_INDEX = "https://download.pytorch.org/whl/cpu"
# Torch's GPU-only dependencies on Linux; none is needed without a GPU.
GPU_ONLY = re.compile(r"^(nvidia-.+|cuda-.+|triton)$")


def _packages() -> list[dict]:
    return tomllib.loads(LOCK.read_text())["package"]


def gpu_only_packages(packages: list[dict]) -> list[str]:
    """The lock's GPU-only packages: torch's CUDA stack, by name."""
    return sorted(p["name"] for p in packages if GPU_ONLY.match(p["name"]))


def torch_version(packages: list[dict]) -> str:
    versions = {p["version"] for p in packages if p["name"] == "torch"}
    if len(versions) != 1:
        sys.exit(f"ci_cpu_torch: expected one torch in {LOCK}, found {sorted(versions) or 'none'}")
    return versions.pop()


def skip_flags(packages: list[dict]) -> str:
    names = ["torch", *gpu_only_packages(packages)]
    return " ".join(f"--no-install-package {n}" for n in names)


def _linux_wheel_size(pkg: dict, py: str) -> int:
    """The size of the wheel a Linux x86_64 runner on CPython ``py`` downloads."""
    found = []
    for wheel in pkg.get("wheels", []):
        pytag, abi, plat = wheel["url"].rsplit("/", 1)[-1][:-len(".whl")].split("-")[-3:]
        if not (plat == "any" or ("linux" in plat and "x86_64" in plat)):
            continue
        if not (pytag.startswith("py") or pytag == f"cp{py}" or abi == "abi3"):
            continue
        found.append(int(wheel.get("size", 0)))
    return max(found, default=0)


def sizes(packages: list[dict], py: str = "313") -> dict:
    gpu = set(gpu_only_packages(packages))
    by_name = {p["name"]: p for p in packages}
    gpu_bytes = sum(_linux_wheel_size(by_name[n], py) for n in gpu)
    torch_bytes = _linux_wheel_size(by_name["torch"], py)
    return {"gpu_only": sorted(gpu), "gpu_bytes": gpu_bytes, "torch_cuda_wheel_bytes": torch_bytes}


def main(argv: list[str]) -> int:
    if len(argv) != 2 or argv[1] not in ("skip-flags", "torch-spec", "sizes"):
        print(__doc__, file=sys.stderr)
        return 2
    packages = _packages()
    if argv[1] == "skip-flags":
        print(skip_flags(packages))
    elif argv[1] == "torch-spec":
        print(f"torch=={torch_version(packages)}+cpu")
    else:
        s = sizes(packages)
        mib = 1024 * 1024
        print(f"GPU-only packages left out ({len(s['gpu_only'])}): {', '.join(s['gpu_only'])}")
        print(f"  their wheels: {s['gpu_bytes'] / mib:.0f} MiB")
        print(f"PyPI torch wheel (CUDA build): {s['torch_cuda_wheel_bytes'] / mib:.0f} MiB")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
