"""Tests for the free-form file converter."""

import tempfile
import pytest
from pathlib import Path
from app.services.converter import (
    is_standardized_format,
    detect_format_issues,
    convert_to_standard_format,
)
from app.services.introspector import load_and_introspect
from tests.conftest import clean_name, find_node

TEST_MODEL = str(Path(__file__).parent.parent / "test_model.py")

FREE_FORM_MODEL = """\
from psyneulink import *
import numpy as np

a = TransferMechanism(input_shapes=[3], function=Linear(), name='a')
b = TransferMechanism(input_shapes=[2], function=Logistic(gain=2.0), name='b')
p = MappingProjection(sender=a, receiver=b, name='p')
c = Composition(name='c')
c.add_node(a)
c.add_node(b)
c.add_projection(p)
"""


@pytest.fixture
def tmp_standard():
    with tempfile.NamedTemporaryFile(suffix=".py", delete=False, mode="w") as f:
        f.write(Path(TEST_MODEL).read_text())
        f.flush()
        yield f.name
    Path(f.name).unlink(missing_ok=True)


@pytest.fixture
def tmp_freeform():
    with tempfile.NamedTemporaryFile(suffix=".py", delete=False, mode="w") as f:
        f.write(FREE_FORM_MODEL)
        f.flush()
        yield f.name
    for suffix in [".py", ".original.py"]:
        Path(f.name).with_suffix(suffix).unlink(missing_ok=True)


def test_is_standardized_detects_standard(tmp_standard):
    source = Path(tmp_standard).read_text()
    assert is_standardized_format(source) is True


def test_is_standardized_detects_freeform(tmp_freeform):
    source = Path(tmp_freeform).read_text()
    assert is_standardized_format(source) is False


def test_detect_issues_on_freeform(tmp_freeform):
    source = Path(tmp_freeform).read_text()
    issues = detect_format_issues(source)
    assert len(issues) >= 1
    assert any("header" in i.lower() for i in issues)


def test_detect_no_issues_on_standard(tmp_standard):
    source = Path(tmp_standard).read_text()
    issues = detect_format_issues(source)
    assert len(issues) == 0


def test_convert_creates_backup(tmp_freeform):
    convert_to_standard_format(tmp_freeform, backup=True)
    backup = Path(tmp_freeform).with_suffix(".original.py")
    assert backup.exists()
    # Backup should contain the original content
    assert "from psyneulink import *" in backup.read_text()


def test_convert_produces_standard_format(tmp_freeform):
    new_source, _ = convert_to_standard_format(tmp_freeform)
    assert is_standardized_format(new_source)
    assert "import psyneulink as pnl" in new_source
    assert "# Mechanisms" in new_source
    assert "# Projections" in new_source
    assert "# Compositions" in new_source


def test_convert_produces_valid_model(tmp_freeform):
    convert_to_standard_format(tmp_freeform)
    result = load_and_introspect(tmp_freeform, use_sandbox=False)
    assert len(result["compositions"]) >= 1
    nodes = [clean_name(n["name"]) for n in result["compositions"][0]["nodes"]]
    assert "a" in nodes
    assert "b" in nodes
