"""Tests for external-edit sync (PyCharm <-> PsyNeuView).

Covers the watcher's external-vs-echo decision and, most importantly, that a
change detected on the watchdog thread actually reaches connected WebSocket
clients. That last hop was silently dropped for the app's whole history: the
watcher fired, but the broadcast was scheduled with ``get_running_loop()`` on a
thread that has no running loop, so every notification vanished into a bare
``except RuntimeError: pass`` (#926).
"""

import asyncio
import os
import threading
import time
from pathlib import Path

import pytest

from app.api import ws as ws_module
from app.services.file_writer import write_model_source
from app.services.watcher import ModelFileWatcher

def _await_message(socket, wanted: str, limit: int = 5) -> dict:
    """Read until a message of type ``wanted`` arrives.

    The WebSocket multiplexes several kinds of message and gives no ordering
    guarantee; asserting on position makes a test fail whenever an unrelated
    message type is added.
    """
    for _ in range(limit):
        message = socket.receive_json()
        if message.get("type") == wanted:
            return message
    raise AssertionError(f"no {wanted!r} message within {limit} messages")


MODEL_SRC = """\
import psyneulink as pnl

a = pnl.TransferMechanism(name='a')
c = pnl.Composition(name='c')
c.add_node(a)
"""

# The watcher debounces, so waits must clear it with room to spare.
DEBOUNCE_MS = 50
SETTLE_S = 1.5
# A file_changed carries a freshly introspected model, and introspection execs
# the model file — seconds, not milliseconds. Poll, but allow real work.
INTROSPECT_S = 60


# A composition inside a composition, so the nested and flattened views differ.
NESTED_SRC = """\
import psyneulink as pnl
leaf = pnl.TransferMechanism(name='leaf')
inner = pnl.Composition(name='inner')
inner.add_node(leaf)
top = pnl.TransferMechanism(name='top')
outer = pnl.Composition(name='outer')
outer.add_node(top)
outer.add_node(inner)
"""


@pytest.fixture
def model_file(tmp_path):
    path = tmp_path / "model.py"
    path.write_text(MODEL_SRC)
    return path


@pytest.fixture
def watcher():
    w = ModelFileWatcher(debounce_ms=DEBOUNCE_MS)
    yield w
    w.stop()


def _wait_for(predicate, timeout=SETTLE_S):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if predicate():
            return True
        time.sleep(0.02)
    return False


def test_external_edit_fires_callback(watcher, model_file):
    """An edit made outside PsyNeuView (PyCharm saving the file) is reported."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    model_file.write_text(MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n")

    assert _wait_for(lambda: fired), "external edit should notify the watcher"
    assert fired[0] == str(model_file)


def test_psyneuview_own_write_does_not_fire(watcher, model_file):
    """PsyNeuView saving the model is not an 'external' edit.

    Without this, fixing the broadcast would make every in-app save bounce back
    as a file_changed and reload the editor underneath the user.
    """
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    new_source = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    watcher.note_internal_write(str(model_file), new_source)
    model_file.write_text(new_source)

    assert not _wait_for(lambda: fired), "our own write must not report as external"


def test_no_op_save_does_not_fire(watcher, model_file):
    """Re-saving identical content (a reflexive Cmd-S in PyCharm) is not a change."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    model_file.write_text(MODEL_SRC)

    assert not _wait_for(lambda: fired), "unchanged content must not report as external"


def test_external_edit_after_own_write_still_fires(watcher, model_file):
    """Echo suppression must not swallow the *next* genuine external edit."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    ours = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    watcher.note_internal_write(str(model_file), ours)
    model_file.write_text(ours)
    assert not _wait_for(lambda: fired, timeout=0.6)

    model_file.write_text(ours + "\nd = pnl.TransferMechanism(name='d')\n")
    assert _wait_for(lambda: fired), "a later external edit must still be reported"


def test_no_time_based_suppression_api_remains(watcher):
    """The timer is gone, not merely unused (#1152).

    `suppress_next()` ignored *every* change for a second after the app wrote,
    which could swallow a genuine save from an external editor — and a save
    landing right after a canvas edit is exactly when two people are working
    the same file. Identity is established by content instead, via
    `note_internal_write`.

    Asserted as an absent attribute rather than by timing. A timing test does
    not discriminate here: FSEvents coalesces and re-delivers, so an edit
    suppressed inside the window still arrives after it, and the test passes
    with the timer present. `test_external_edit_after_own_write_still_fires`
    is the behavioural guard — it fails with the timer reinstated.

    Leaving the method callable invites it back: it reads as the obvious way
    to stop an echo.
    """
    assert not hasattr(watcher, "suppress_next")
    assert not hasattr(watcher, "_suppress_until")


def test_write_model_source_marks_write_as_internal(watcher, model_file):
    """The app's real write path routes through the watcher-aware helper."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    import app.services.file_writer as fw

    original = fw.file_watcher
    fw.file_watcher = watcher
    try:
        write_model_source(model_file, MODEL_SRC + "\n# edited in PsyNeuView\n")
    finally:
        fw.file_watcher = original

    assert not _wait_for(lambda: fired), "write_model_source must suppress the echo"


class _FakeClient:
    """Stands in for a connected WebSocket client."""

    def __init__(self):
        self.messages = []

    async def send_json(self, message):
        self.messages.append(message)


def test_file_change_broadcast_reaches_clients_from_watcher_thread(model_file):
    """The regression: a change seen on the watchdog thread must reach the browser.

    ``_on_file_changed`` runs on a watchdog timer thread. It has to hand the
    coroutine to the event loop serving the WebSocket, not ask for a running
    loop it will never find.
    """
    client = _FakeClient()

    async def scenario():
        ws_module._connected_clients.add(client)
        ws_module._loop = asyncio.get_running_loop()
        # Changes go to the windows following the file (#272).
        ws_module.file_watcher.subscribe(client, str(model_file), lambda p: None)
        try:
            # Call from a non-event-loop thread, exactly as watchdog does.
            done = threading.Event()
            threading.Thread(
                target=lambda: (ws_module._on_file_changed(str(model_file)), done.set()),
                daemon=True,
            ).start()
            assert done.wait(INTROSPECT_S), "_on_file_changed should finish"

            deadline = time.time() + SETTLE_S
            while not client.messages and time.time() < deadline:
                await asyncio.sleep(0.02)
        finally:
            ws_module.file_watcher.unsubscribe(client)
            ws_module._connected_clients.discard(client)
            ws_module._loop = None

    asyncio.run(scenario())

    assert client.messages, "file_changed must be delivered to connected clients"
    message = client.messages[0]
    assert message["type"] == "file_changed"
    assert message["filePath"] == str(model_file)
    assert "a = pnl.TransferMechanism" in message["source"]


def test_broadcast_without_a_loop_is_survivable(model_file):
    """No loop captured yet -> log and move on, never raise on the watchdog thread."""
    ws_module._loop = None
    ws_module._on_file_changed(str(model_file))  # must not raise


class _DeadClient:
    """A client whose socket has gone away."""

    async def send_json(self, message):
        raise ConnectionError("socket closed")


def test_broadcast_delivers_and_prunes_dead_clients():
    """``broadcast`` must reach live clients and drop dead ones.

    It previously pruned with ``_connected_clients -= dead``, which rebinds the
    module global and so made the name local to the function — raising
    UnboundLocalError on its own first line. Nothing was ever broadcast; the
    dropped-loop bug upstream meant no one noticed.
    """
    live, dead = _FakeClient(), _DeadClient()

    async def scenario():
        ws_module._connected_clients.update({live, dead})
        try:
            await ws_module.broadcast({"type": "file_changed"})
        finally:
            ws_module._connected_clients.discard(live)
            ws_module._connected_clients.discard(dead)

    asyncio.run(scenario())

    assert live.messages == [{"type": "file_changed"}]
    assert dead not in ws_module._connected_clients


def test_end_to_end_external_edit_reaches_websocket_client(tmp_path):
    """The whole round trip through the real app: PyCharm saves, the browser hears.

    Exercises the actual FastAPI app and /ws endpoint rather than the pieces —
    the loop capture, the watchdog thread, the broadcast, and re-introspection
    of the edited source.
    """
    from fastapi.testclient import TestClient

    from app.main import app

    model = tmp_path / "model.py"
    model.write_text(MODEL_SRC)

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as socket:
            socket.send_json({"type": "watch_file", "filePath": str(model)})
            # The socket also carries presence updates (#1082), which may
            # arrive first. Wait for the ack rather than assuming it is the
            # first message — the protocol never promised an order, and the
            # frontend doesn't assume one either.
            assert _await_message(socket, "watching")

            # Stand in for PyCharm saving a new node into the file.
            time.sleep(0.3)
            model.write_text(
                MODEL_SRC + "b = pnl.TransferMechanism(name='b')\nc.add_node(b)\n"
            )

            message = _await_message(socket, "file_changed")

    assert message["type"] == "file_changed"
    assert message["filePath"] == str(model)
    assert "name='b'" in message["source"]
    # #442: no graph rides along. Each window re-reads the model in its own
    # view (nested, flattened, PyTorch); one built here came back nested.
    assert "model" not in message


def test_an_outside_edit_reads_back_in_each_view(tmp_path):
    """#442: after file_changed, a window re-reads the model in the view it
    shows. The load route builds the edited file in the view asked for, so a
    flattened window gets the flattened graph and a nested one the nested."""
    from fastapi.testclient import TestClient

    from app.main import app

    model = tmp_path / "model.py"
    model.write_text(NESTED_SRC)

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as socket:
            socket.send_json({"type": "watch_file", "filePath": str(model)})
            assert _await_message(socket, "watching")
            time.sleep(0.3)
            model.write_text(NESTED_SRC.replace("name='leaf'", "name='leaf_2'"))
            message = _await_message(socket, "file_changed")
        assert "name='leaf_2'" in message["source"]
        assert "model" not in message

        def outer_nodes(view):
            body = client.post("/api/model/load", json={"file_path": str(model), **view}).json()
            outer = next(c for c in body["model"]["compositions"] if c["name"] == "outer")
            return {n.get("name") for n in outer["nodes"]}

        nested_nodes = outer_nodes({})
        flat_nodes = outer_nodes({"flat": True})
    # Nested: the outer composition holds the inner one as a node.
    assert "inner" in nested_nodes and "leaf_2" not in nested_nodes, nested_nodes
    # Flattened: the inner composition's node is drawn in the outer graph.
    assert "leaf_2" in flat_nodes and "inner" not in flat_nodes, flat_nodes


def test_two_windows_on_two_models_in_one_folder_each_hear_their_own(tmp_path, monkeypatch):
    """#308: the second model in a folder was never watched on macOS.

    Two sockets, as two windows, each watching its own model in one folder;
    an outside edit to the second reaches the second window.
    """
    from fastapi.testclient import TestClient

    from app.main import app

    # Reading the socket blocks with no timeout, so a missed edit would hang
    # the test. Wait, with a limit, for the watcher to report it first.
    noticed = threading.Event()
    on_changed = ws_module._on_file_changed

    def noting(path):
        noticed.set()
        on_changed(path)

    monkeypatch.setattr(ws_module, "_on_file_changed", noting)

    first = tmp_path / "first.py"
    second = tmp_path / "second.py"
    first.write_text(MODEL_SRC)
    second.write_text(MODEL_SRC)

    with TestClient(app) as client:
        with client.websocket_connect("/ws") as one, client.websocket_connect("/ws") as two:
            one.send_json({"type": "watch_file", "filePath": str(first)})
            assert _await_message(one, "watching")
            two.send_json({"type": "watch_file", "filePath": str(second)})
            assert _await_message(two, "watching")

            time.sleep(0.3)
            second.write_text(
                MODEL_SRC + "b = pnl.TransferMechanism(name='b')\nc.add_node(b)\n"
            )
            assert noticed.wait(5.0), "the second model in the folder is watched"
            message = _await_message(two, "file_changed")

    assert message["filePath"] == str(second)
    assert "name='b'" in message["source"]


def test_a_watch_that_cannot_start_is_not_confirmed(tmp_path, monkeypatch):
    """#308: a failed watch used to look like a working one. Now the window
    is told it isn't watching, and the sync indicator says so."""
    from fastapi.testclient import TestClient

    from app.main import app
    from app.services.watcher import WatchUnavailable

    model = tmp_path / "model.py"
    model.write_text(MODEL_SRC)

    def refuse(subscriber, file_path, callback):
        raise WatchUnavailable(f"Can't watch {tmp_path}")

    monkeypatch.setattr(ws_module.file_watcher, "subscribe", refuse)
    with TestClient(app) as client:
        with client.websocket_connect("/ws") as socket:
            socket.send_json({"type": "watch_file", "filePath": str(model)})
            reply = _await_message(socket, "stopped_watching")
            # The socket is still serving after the failure.
            socket.send_json({"type": "no-such-message"})
            assert _await_message(socket, "error")
    assert reply["filePath"] == str(model)
    assert "Can't watch" in reply["reason"]


# --- How real editors save -------------------------------------------------
#
# Writing in place is only one of several strategies, and our other tests only
# exercise that one. JetBrains IDEs default to "safe write" (temp file, then
# rename over the original) and VS Code can be configured the same way, so the
# save an actual user makes may never produce a modification event at all.


def _save_in_place(path: Path, content: str) -> None:
    path.write_text(content)


def _save_atomic_rename(path: Path, content: str) -> None:
    """JetBrains "safe write", VS Code atomic save."""
    tmp = path.with_suffix(path.suffix + ".tmp~")
    tmp.write_text(content)
    os.replace(tmp, path)


def _save_backup_then_create(path: Path, content: str) -> None:
    """Move the original aside, write a fresh file in its place."""
    os.replace(path, path.with_suffix(path.suffix + ".bak~"))
    path.write_text(content)


@pytest.mark.parametrize(
    "save",
    [_save_in_place, _save_atomic_rename, _save_backup_then_create],
    ids=["in-place", "atomic-rename", "backup-then-create"],
)
def test_watcher_sees_every_editor_save_strategy(watcher, model_file, save):
    """However the editor writes the file, we notice it changed."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    save(model_file, MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n")

    assert _wait_for(lambda: fired), "an external save must be reported however it was written"


@pytest.mark.parametrize(
    "save",
    [_save_in_place, _save_atomic_rename, _save_backup_then_create],
    ids=["in-place", "atomic-rename", "backup-then-create"],
)
def test_echo_suppression_holds_across_save_strategies(watcher, model_file, save):
    """Broadening what we listen for must not reintroduce the echo."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    ours = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    watcher.note_internal_write(str(model_file), ours)
    save(model_file, ours)

    assert not _wait_for(lambda: fired), "our own write is not external, however it lands"


def test_an_event_seen_mid_write_does_not_turn_our_save_into_an_outside_edit(watcher, model_file):
    """The watcher used to hash the file the moment an event arrived (#1284).

    A save that empties the file first (in place, or backup-then-create) can
    deliver its event while the file is still empty; that hash matched nothing
    known, so our own save was reported as external. Driven by hand here so the
    race happens every time instead of only under load.
    """
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    ours = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    watcher.note_internal_write(str(model_file), ours)

    model_file.write_text("")          # the save has emptied the file...
    watcher._on_file_changed()         # ...and its event arrives right now
    model_file.write_text(ours)        # then the content lands
    watcher._on_file_changed()

    assert not _wait_for(lambda: fired), "our own save must not report as external"



# --- A save that stalls halfway (#490) -------------------------------------
#
# Under load, a save that truncates first can stay empty for longer than the
# debounce. The watcher used to judge whatever it read when the debounce
# ended, so it saw the empty file, matched nothing it knew, and reported our
# own save as an outside edit. It now reads twice and judges only content
# that held still, and gives an emptied file longer still.


def test_a_save_that_stalls_past_the_debounce_is_not_an_outside_edit(watcher, model_file):
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    ours = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    watcher.note_internal_write(str(model_file), ours)

    model_file.write_text("")          # the save has emptied the file...
    watcher._on_file_changed()         # ...its event arrives...
    time.sleep(DEBOUNCE_MS / 1000 * 1.6)  # ...the debounce ends while it is still empty...
    model_file.write_text(ours)        # ...and only then does the content land,
                                       # with its own event lost or coalesced.

    assert not _wait_for(lambda: fired), "a stalled save of ours is not external"


class _NoFolders:
    """Stands in for the shared folder watches: no real file events arrive."""

    def add(self, folder, watcher):
        pass

    def remove(self, folder, watcher):
        pass


class _HandTimer:
    """The watcher's one timer, run by the test instead of by the clock.

    The watcher keeps at most one timer: scheduling replaces it. Run by hand,
    a stall is exactly as long as the test says, however loaded the machine.
    """

    def __init__(self, watcher):
        self.queued = None
        watcher._schedule = lambda delay_ms, fn: setattr(self, "queued", fn)

    def step(self) -> None:
        fn, self.queued = self.queued, None
        assert fn is not None, "the watcher has nothing waiting"
        fn()

    def run_out(self, limit: int = 20) -> None:
        for _ in range(limit):
            if self.queued is None:
                return
            self.step()
        raise AssertionError("the watcher never settled")


@pytest.fixture
def hand_watcher():
    w = ModelFileWatcher(debounce_ms=DEBOUNCE_MS, folders=_NoFolders())
    yield w, _HandTimer(w)
    w.stop()


@pytest.mark.parametrize("event", ["arrives", "is-lost"])
def test_a_partial_write_that_stalls_is_judged_on_the_finished_content(
        hand_watcher, model_file, event):
    """Half a file is not the edit; the finished file is, and it is reported once.

    This used to sleep for the stall and let the real timers run (#831). The
    stall was 80 ms; the watcher reads again about 100 ms after the first
    write. Under a loaded CI machine the second write landed after that
    second read, so the half file had held still, was reported as an edit,
    and the finished file was then reported again. With the timers run by
    hand the second write always lands inside the settle window.
    """
    watcher, timer = hand_watcher
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(Path(p).read_text()))

    theirs = MODEL_SRC + "\nb = pnl.TransferMechanism(name='b')\n"
    model_file.write_text(theirs[:20])
    watcher._on_file_changed()
    timer.step()                       # the debounce ends: half a file is read...
    assert not fired, "half a file is not reported on first sight"
    model_file.write_text(theirs)      # ...and the rest lands before it is confirmed,
    if event == "arrives":             # its own event arriving, or lost/coalesced.
        watcher._on_file_changed()
    timer.run_out()

    assert fired == [theirs], "the finished outside edit is reported, once"


def test_emptying_the_file_on_purpose_is_still_reported(watcher, model_file):
    """The extra patience for an empty file is a wait, not a filter."""
    fired = []
    watcher.watch(str(model_file), lambda p: fired.append(p))

    model_file.write_text("")

    assert _wait_for(lambda: fired), "an emptied model is an outside edit too"


# --- PsyNeuView's own writes are atomic (#490) -----------------------------


def test_a_reader_never_sees_a_half_written_model(model_file):
    """While PsyNeuView writes, a reader sees the old content or the new, whole."""
    versions = [MODEL_SRC + f"\n# version {i}\n" + "x = 1\n" * (200 + i) for i in range(60)]
    allowed = set(versions) | {MODEL_SRC}
    seen_bad = []
    stop = threading.Event()

    def read_constantly():
        while not stop.is_set():
            try:
                text = model_file.read_text()
            except FileNotFoundError:
                seen_bad.append("<missing>")
                continue
            if text not in allowed:
                seen_bad.append(text[:40])

    reader = threading.Thread(target=read_constantly, daemon=True)
    reader.start()
    try:
        for v in versions:
            write_model_source(model_file, v)
    finally:
        stop.set()
        reader.join(5)

    assert not seen_bad, f"a reader saw a missing or partial file: {seen_bad[:3]}"
    assert model_file.read_text() == versions[-1]


def test_atomic_write_keeps_permissions_and_leaves_nothing_behind(model_file):
    os.chmod(model_file, 0o640)
    write_model_source(model_file, MODEL_SRC + "\n# edited\n")
    assert (model_file.stat().st_mode & 0o777) == 0o640
    assert sorted(p.name for p in model_file.parent.iterdir()) == ["model.py"]


def test_atomic_write_through_a_symlink_keeps_the_link(tmp_path, model_file):
    link = tmp_path / "link.py"
    link.symlink_to(model_file)
    write_model_source(link, MODEL_SRC + "\n# via the link\n")
    assert link.is_symlink()
    assert model_file.read_text().endswith("# via the link\n")


def test_atomic_write_creates_a_new_model(tmp_path):
    new = tmp_path / "new_model.py"
    write_model_source(new, MODEL_SRC)
    assert new.read_text() == MODEL_SRC


@pytest.mark.skipif(os.geteuid() == 0, reason="root ignores folder permissions")
def test_atomic_write_falls_back_in_a_folder_that_refuses_new_files(tmp_path):
    folder = tmp_path / "locked"
    folder.mkdir()
    model = folder / "model.py"
    model.write_text(MODEL_SRC)
    os.chmod(folder, 0o555)
    try:
        write_model_source(model, MODEL_SRC + "\n# edited\n")
    finally:
        os.chmod(folder, 0o755)
    assert model.read_text().endswith("# edited\n")


@pytest.mark.parametrize("debounce_ms", [DEBOUNCE_MS, 500])
def test_watcher_recognises_our_atomic_write_as_ours(model_file, debounce_ms):
    """The replace gives the model a new file; the watcher must still know it is ours."""
    w = ModelFileWatcher(debounce_ms=debounce_ms)
    fired = []
    w.watch(str(model_file), lambda p: fired.append(p))
    import app.services.file_writer as fw

    original = fw.file_watcher
    fw.file_watcher = w
    try:
        write_model_source(model_file, MODEL_SRC + "\n# ours\n")
        assert not _wait_for(lambda: fired, timeout=debounce_ms / 1000 + 1.0)
        # ...and the watch survives the replace: a later outside edit is seen.
        model_file.write_text(MODEL_SRC + "\n# theirs\n")
        assert _wait_for(lambda: fired, timeout=debounce_ms / 1000 + 2.0)
    finally:
        fw.file_watcher = original
        w.stop()
