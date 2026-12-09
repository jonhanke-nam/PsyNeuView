#!/usr/bin/env bash
# Installs the backend for CI's Linux jobs, with CPU-only torch (#687).
#
#   scripts/ci-install-backend.sh [uv sync options, e.g. --extra dev]
#
# Everything comes from backend/uv.lock, exactly as before (#247), except:
#   - torch comes from PyTorch's CPU index, at the lock's version, instead of
#     PyPI's build, which on Linux pulls ~2 GB of CUDA wheels (nvidia-*,
#     cuda-*, triton) that a runner without a GPU never uses and that timed
#     out downloading (#686);
#   - PsyNeuLink goes in on top from PSYNEULINK_GIT_REF, the way the Mac app
#     puts a user's chosen source on top.
# The lock is unchanged, so users and the macOS app (which has no CUDA)
# install what they did before. Then it fails if any nvidia-* package got in.
#
# Run from anywhere; needs uv, python (the interpreter to use) and
# PSYNEULINK_GIT_REF in the environment.
set -euo pipefail

: "${PSYNEULINK_GIT_REF:?PSYNEULINK_GIT_REF must be set}"
here="$(cd "$(dirname "$0")" && pwd)"
cd "$here/../backend"

start=$SECONDS
# shellcheck disable=SC2046  # the flags are meant to split
uv sync --frozen "$@" --no-install-package psyneulink \
  $(python3 "$here/ci_cpu_torch.py" skip-flags) --python "$(command -v python)"
# --no-deps: torch's own dependencies are already in, from the lock.
uv pip install --python .venv/bin/python --no-deps \
  --index-url https://download.pytorch.org/whl/cpu "$(python3 "$here/ci_cpu_torch.py" torch-spec)"
uv pip install --python .venv/bin/python \
  "git+https://github.com/PrincetonUniversity/PsyNeuLink.git@${PSYNEULINK_GIT_REF}"
echo "Installed in $((SECONDS - start)) s; the environment is $(du -sh .venv | cut -f1)."

# No CUDA in CI (#687): a later lock or PsyNeuLink that brings it back fails here.
if uv pip list --python .venv/bin/python | grep -iE '^nvidia-'; then
  echo "::error::CUDA packages (nvidia-*) are installed; CI's Linux jobs must use CPU-only torch (#687)."
  exit 1
fi
.venv/bin/python -c "import torch; assert torch.version.cuda is None, torch.version.cuda; print('torch', torch.__version__, '(CPU only)')"
