"""backend/uv.lock is the one place that says which PsyNeuLink CI tests (#790).

It used to be a commit written into four workflows and the Dockerfile. All of
them stayed on July's 0.19 while people ran 0.20.2 and 0.21.1.
"""

import re
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"

# A version or commit of PsyNeuLink written out.
WRITTEN_OUT = re.compile(
    r"PSYNEULINK_GIT_REF|PsyNeuLink(\.git)?@[0-9a-f]{7,40}\b|\bpsyneulink==\d", re.I)


def test_no_other_place_names_a_psyneulink_version():
    files = [*WORKFLOWS.glob("*.yml"), ROOT / "Dockerfile", ROOT / "scripts" / "ci-install-backend.sh"]
    assert len(files) > 8
    found = {f.name: m.group() for f in files if (m := WRITTEN_OUT.search(f.read_text()))}
    assert not found, f"take it from backend/uv.lock instead (scripts/locked_psyneulink.py): {found}"


def test_the_ci_install_takes_psyneulink_from_the_lock():
    script = (ROOT / "scripts" / "ci-install-backend.sh").read_text()
    assert "uv sync --frozen" in script and "--no-install-package psyneulink" not in script


def test_the_version_is_read_from_the_lock(tmp_path):
    def printed(*args):
        return subprocess.run([sys.executable, str(ROOT / "scripts" / "locked_psyneulink.py"), *args],
                              capture_output=True, text=True, check=True).stdout.strip()
    assert re.fullmatch(r"\d+(\.\d+)+", printed())
    lock = tmp_path / "uv.lock"
    lock.write_text('[[package]]\nname = "leabra-psyneulink"\nversion = "9"\n'
                    '[[package]]\nname = "psyneulink"\nversion = "1.2.3.0"\n')
    assert printed(str(lock)) == "1.2.3.0"


def test_the_nightly_covers_the_oldest_supported_the_newest_release_and_devel():
    flow = yaml.safe_load((WORKFLOWS / "backend-tests-pip.yml").read_text())
    oldest, *rest = flow["jobs"]["pip-tests"]["strategy"]["matrix"]["psyneulink"]
    assert re.fullmatch(r"\d+(\.\d+){3}", oldest) and rest == ["release", "devel"]
