"""How the server reads the review record while other threads read it too
(#311, U5).

The import guard's audit hook reads the record from whichever thread opens
a file (the sandbox's sweep, a worker's stderr reader, a request). A read
that started while the record's backup was still there could finish after
the backup was deleted, and its answer was kept under a key that covered
the record alone, so the record and backup, both gone, read as "not
broken" from then on. Caught by CI on PR #841 (u5 in
test_os_sandbox_routes.py), one run in many; here it is made to happen
every time.
"""

from __future__ import annotations

import threading
from pathlib import Path

import pytest

from app.services.assistant import import_guard, review


def _written(tmp_path: Path) -> Path:
    model = tmp_path / "m.py"
    model.write_text("x = 1\n")
    review.mark_unreviewed(str(model), "x = 1\n")
    review.mark_unreviewed(str(model), "x = 2\n")  # so a backup exists too
    assert review.state_path().exists() and review.backup_path().exists()
    assert review.written_marker_path().exists()
    return model


def test_a_read_in_flight_as_the_record_and_backup_go_isnt_kept(tmp_path, monkeypatch):
    _written(tmp_path)
    sp, bak = review.state_path(), review.backup_path()
    sp.unlink()  # the record first; its backup is still there

    read, go = threading.Event(), threading.Event()
    real_read_state = import_guard.read_state
    reader: list[threading.Thread] = []

    def slow_read_state(path):
        out = real_read_state(path)
        if reader and threading.current_thread() is reader[0]:
            read.set()  # read from the backup...
            go.wait(10)  # ...and not yet stored
        return out

    monkeypatch.setattr(import_guard, "read_state", slow_read_state)
    review._cache = None
    t = threading.Thread(target=review._load)
    reader.append(t)
    t.start()
    assert read.wait(10)
    bak.unlink()  # now both are gone
    review._cache = None
    go.set()
    t.join(10)

    assert review.state_broken(), "the record and its backup are gone, yet a read from before reads as not broken"


def test_a_backup_put_back_while_the_record_is_missing_is_read(tmp_path):
    model = _written(tmp_path)
    sp, bak = review.state_path(), review.backup_path()
    kept = bak.read_bytes()
    sp.unlink()
    bak.unlink()
    assert review.state_broken()
    bak.write_bytes(kept)  # restored from a backup of the user's
    assert not review.state_broken()
    assert review.is_tracked(str(model))


def test_a_marker_that_cant_be_left_refuses_the_write(tmp_path, monkeypatch):
    blocker = tmp_path / "a-file"
    blocker.write_text("")
    monkeypatch.setattr(review, "written_marker_path", lambda: blocker / "review.json.written")
    model = tmp_path / "m.py"
    with pytest.raises(OSError):
        review.mark_unreviewed(str(model), "x = 1\n")
    # Nothing recorded: the caller doesn't write the file either.
    assert not review.state_path().exists()
