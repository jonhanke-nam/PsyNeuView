"""Release-candidate tags must pass "Version matches tag"; wrong ones must not (#491).

`scripts/check_version_tag.py` is what `.github/workflows/version-matches-tag.yml`
runs on every `v*` tag. A candidate (`v0.6.18-rc2`) is a build of the version
it leads up to, so it must match that base version; a final tag must match
exactly. A check that fails on every candidate teaches everyone to ignore red,
and one that passes a wrong version lets About and Settings misreport it.
"""

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "check_version_tag.py"

_spec = importlib.util.spec_from_file_location("check_version_tag", SCRIPT)
cvt = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cvt)


@pytest.mark.parametrize(
    "tag, declared, ok",
    [
        ("v0.6.18-rc2", "0.6.18", True),
        ("0.6.18-rc2", "0.6.18", True),
        ("v0.6.18-rc10", "0.6.18", True),
        ("v0.6.19-rc1", "0.6.18", False),
        ("v0.6.18", "0.6.18", True),
        ("v0.6.18", "0.6.19", False),
        # Only a trailing -rcN is a candidate; anything else stays exact.
        ("v0.6.18-beta1", "0.6.18", False),
        ("v0.6.18-rc", "0.6.18", False),
        ("v0.6.18-rc2", "0.6.18-rc2", False),
        ("v0.6.18", "", False),
    ],
)
def test_tag_matches(tag, declared, ok):
    assert cvt.tag_matches(tag, declared) is ok


def _repo(tmp_path, version):
    (tmp_path / "backend" / "app").mkdir(parents=True)
    (tmp_path / "backend" / "pyproject.toml").write_text(
        f'[project]\nname = "psyneuview"\nversion = "{version}"\n'
    )
    (tmp_path / "backend" / "app" / "__init__.py").write_text(
        f'__version__ = "{version}"\n'
    )
    return tmp_path


def _run(root, tag):
    return subprocess.run(
        [sys.executable, str(SCRIPT), tag, "--root", str(root)],
        capture_output=True, text=True,
    )


def test_script_passes_candidate_of_declared_version(tmp_path):
    r = _run(_repo(tmp_path, "0.6.18"), "v0.6.18-rc2")
    assert r.returncode == 0, r.stdout + r.stderr
    assert "They agree." in r.stdout


def test_script_fails_candidate_of_next_version(tmp_path):
    r = _run(_repo(tmp_path, "0.6.18"), "v0.6.19-rc1")
    assert r.returncode == 1
    assert r.stdout.count("::error::") == 2


def test_script_names_the_one_file_that_drifted(tmp_path):
    root = _repo(tmp_path, "0.6.18")
    (root / "backend" / "app" / "__init__.py").write_text('__version__ = "0.6.17"\n')
    r = _run(root, "v0.6.18")
    assert r.returncode == 1
    assert "backend/app/__init__.py says 0.6.17" in r.stdout
    assert "pyproject.toml says" not in r.stdout


def test_script_agrees_with_this_repository():
    """The real files agree with each other, so their own final tag passes."""
    root = SCRIPT.parents[1]
    version = cvt.read_pyproject_version(root)
    assert version and version == cvt.read_init_version(root)
    assert _run(root, f"v{version}").returncode == 0
