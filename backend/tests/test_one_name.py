"""One name everywhere: PsyNeuView, with the old spelling still understood (#258).

The project was first spelled "PsyNewView", and that spelling was left in the
package name, the settings file, environment variables and browser settings.
"""

import importlib.util
import subprocess
from pathlib import Path

import pytest

from app.services import app_config, env_names

REPO = Path(__file__).resolve().parents[2]
# scripts/ is not a package: loaded from its file, as test_code_scan.py does.
_spec = importlib.util.spec_from_file_location("check_one_name", REPO / "scripts" / "check_one_name.py")
check_one_name = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check_one_name)


def test_the_old_spelling_appears_only_where_it_is_understood():
    # The search and its allowed list live in scripts/check_one_name.py, so the
    # frontend CI job runs the same check without the backend (#940).
    assert check_one_name.offenders() == []


def test_the_check_finds_a_new_file_with_the_old_spelling(tmp_path):
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    (tmp_path / "ok.py").write_text("PsyNeuView\n")
    (tmp_path / "bad.ts").write_text("const key = 'psy" + "newview-x';\n")
    subprocess.run(["git", "add", "."], cwd=tmp_path, check=True)
    assert check_one_name.offenders(tmp_path) == ["bad.ts"]


# ── Environment variables ────────────────────────────────────────────────


def test_the_new_name_is_read(monkeypatch):
    monkeypatch.delenv("PSYNEWVIEW_WORKING_DIR", raising=False)
    monkeypatch.setenv("PSYNEUVIEW_WORKING_DIR", "/new")
    assert env_names.env("WORKING_DIR") == "/new"
    assert env_names.set_by("WORKING_DIR") == "PSYNEUVIEW_WORKING_DIR"


def test_the_old_name_is_still_read(monkeypatch):
    # A Mac app from before the rename sets the old name.
    monkeypatch.delenv("PSYNEUVIEW_WORKING_DIR", raising=False)
    monkeypatch.setenv("PSYNEWVIEW_WORKING_DIR", "/old")
    assert env_names.env("WORKING_DIR") == "/old"
    assert env_names.set_by("WORKING_DIR") == "PSYNEWVIEW_WORKING_DIR"


def test_the_new_name_wins(monkeypatch):
    monkeypatch.setenv("PSYNEUVIEW_MODELS_DIR", "/new")
    monkeypatch.setenv("PSYNEWVIEW_MODELS_DIR", "/old")
    assert env_names.env("MODELS_DIR") == "/new"


def test_neither_gives_the_default(monkeypatch):
    monkeypatch.delenv("PSYNEUVIEW_LOG_LEVEL", raising=False)
    monkeypatch.delenv("PSYNEWVIEW_LOG_LEVEL", raising=False)
    assert env_names.env("LOG_LEVEL", "INFO") == "INFO"
    assert env_names.set_by("LOG_LEVEL") is None


# ── The settings file ────────────────────────────────────────────────────


def test_the_old_file_moves_and_its_name_still_works(tmp_path):
    old, new = tmp_path / ".psynewview.json", tmp_path / ".psyneuview.json"
    old.write_text('{"autosave": true}')
    assert app_config.migrate_legacy_config(new, old) is True
    assert new.read_text() == '{"autosave": true}'
    assert old.is_symlink() and old.resolve() == new.resolve()
    # Something still writing the old name writes the same file.
    old.write_text('{"autosave": false}')
    assert new.read_text() == '{"autosave": false}'


def test_an_existing_new_file_is_never_overwritten(tmp_path):
    old, new = tmp_path / ".psynewview.json", tmp_path / ".psyneuview.json"
    old.write_text('{"from": "old"}')
    new.write_text('{"from": "new"}')
    assert app_config.migrate_legacy_config(new, old) is False
    assert new.read_text() == '{"from": "new"}'
    assert old.read_text() == '{"from": "old"}'


def test_nothing_to_move(tmp_path):
    assert app_config.migrate_legacy_config(tmp_path / "n.json", tmp_path / "o.json") is False


def test_moving_twice_is_harmless(tmp_path):
    old, new = tmp_path / ".psynewview.json", tmp_path / ".psyneuview.json"
    old.write_text("{}")
    app_config.migrate_legacy_config(new, old)
    assert app_config.migrate_legacy_config(new, old) is False
    assert old.is_symlink()
