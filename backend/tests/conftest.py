"""Shared test utilities."""

import os
from pathlib import Path
import re

import pytest

# FastAPI's test client calls itself "testserver".
os.environ.setdefault("PSYNEUVIEW_ALLOWED_HOSTS", "testserver")

# The AI assistant is an experimental feature, off by default (#200). The
# suite runs in one state per run: off unless PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=1
# (CI runs both). Fixed here, before the app is imported, so a developer's own
# preferences file never decides it.
os.environ.setdefault("PSYNEUVIEW_ASSISTANT_EXPERIMENTAL", "0")

# Many tests build a model here to look at it. The server never may (#817).
os.environ.setdefault("PSYNEUVIEW_TESTS_RUN_MODELS_IN_PROCESS", "1")

# The assistant's page secret (#381) is fixed for the run, so the tests' own
# page client (tests/assistant_page.py) can send it.
from app.services.assistant import page_secret as _page_secret  # noqa: E402

try:
    from tests.assistant_page import PAGE_SECRET as _PAGE_SECRET  # noqa: E402
except ModuleNotFoundError:
    # A copy of this conftest run outside the backend folder
    # (test_app_config.py's pytester run): no page client there.
    _PAGE_SECRET = None
if _PAGE_SECRET:
    _page_secret.use_for_tests(_PAGE_SECRET)

# For the test of the real-preferences-file guard below (#1292).
pytest_plugins = ["pytester"]


@pytest.fixture(autouse=True)
def _clear_pnl_registries():
    """Reset PsyNeuLink's global name registries before each test.

    Loading the same model file more than once per process re-registers its
    mechanisms, so PsyNeuLink appends a ``-N`` instance suffix (``STATE`` ->
    ``STATE-1``). That leaks across tests: a test asserting on the bare name
    passes alone but fails once an earlier test has loaded the same model. The
    live app never sees this (each run loads in a fresh sandbox subprocess), so
    clearing the registries per test makes the suite order-independent.
    """
    try:
        import psyneulink as pnl
    except ImportError:
        yield
        return
    for registry in pnl.primary_registries:
        pnl.clear_registry(registry)
    yield


@pytest.fixture(autouse=True)
def _installs_use_pip_unless_a_test_says(monkeypatch):
    """Install tests fake pip's subprocess. A developer's or a runner's own
    uv must not take the uv route under them (#244); tests of that route set
    ``PSYNEUVIEW_UV`` themselves."""
    monkeypatch.setenv("PSYNEUVIEW_UV", "off")


@pytest.fixture(autouse=True)
def _isolate_user_preferences(tmp_path, monkeypatch):
    """Point every test at a throwaway preferences file (#1025).

    Without this, any test that sets a persisted preference — the global
    sidecar-placement default, install or file history — writes to the
    developer's real ``~/.psyneuview.json``. Isolation used to be opt-in, per
    test, by patching one module's constant; a test that forgot, or patched the
    wrong one of the four modules sharing the file, wrote to the real one.
    A test that needs the real default path can still ``delenv`` it.
    """
    from app.services.app_config import CONFIG_ENV

    # Beside the test's folder, not in it: the settings file is protected
    # under the OS sandbox (#311), and on Linux a declared output folder
    # holding a protected file takes no new files at its top.
    prefs = _beside(tmp_path, "prefs")
    prefs.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv(CONFIG_ENV, str(prefs / "user-prefs.json"))
    # And no PsyNeuLink update checks (#9). A test that starts the app with its
    # lifespan (TestClient) started the check scheduler, whose first check
    # finished a network round trip later, inside some other test, and wrote
    # `pnl_update_state` to whatever preferences file was current: the real one,
    # when that test had unset the override. Tests of the checks themselves
    # call them directly, or set this back.
    monkeypatch.setenv("PSYNEUVIEW_PNL_UPDATE_CHECKS", "0")
    yield


def _real_preferences_snapshot() -> bytes | None:
    from app.services.app_config import DEFAULT_CONFIG_FILE

    try:
        return DEFAULT_CONFIG_FILE.read_bytes()
    except FileNotFoundError:
        return None
    except OSError:
        return b"<unreadable>"


@pytest.fixture(autouse=True)
def _guard_real_preferences_file(request):
    """Fail any test that changes the developer's real ``~/.psyneuview.json`` (#1292).

    The isolation above keeps the app's own writers away from it, but a test
    that unsets the override, or code that finds the file some other way,
    still can: a placeholder ``owner/repo`` source was found recorded in a
    real preferences file, written by a test while #1025 was being worked
    on. The file is snapshotted before and after each test, so the test that
    wrote it is the one that fails, by name.
    """
    from app.services.app_config import DEFAULT_CONFIG_FILE

    before = _real_preferences_snapshot()
    yield
    after = _real_preferences_snapshot()
    assert after == before, (
        f"{request.node.nodeid} changed the real preferences file {DEFAULT_CONFIG_FILE}. "
        "Tests must write a temporary file: the conftest sets PSYNEUVIEW_CONFIG_FILE "
        "for every test, so a test that unsets it must not write preferences. "
        "(If PsyNeuView itself was running and changed the file during the run, "
        "run the test again.)"
    )


def _beside(tmp_path, kind: str) -> Path:
    """A folder for this test beside its tmp_path, inside the session's
    temporary root (``<basetemp>/<kind>/<test>``). Not a sibling of the root
    itself: another pytest session started by the same user removes
    ``pytest-*`` folders it doesn't recognise, which took the review record
    away mid-test (#311, T4)."""
    return tmp_path.parent / f"zz-{kind}" / tmp_path.name


@pytest.fixture(autouse=True, scope="session")
def _sandboxed_models_may_write_in_test_folders(tmp_path_factory):
    """Under the operating-system sandbox (#311) a model may write only in
    its task folder and the declared output folders. Tests' models write
    markers in their temporary folders, so those are declared; the review
    state inside them stays unwritable (it is protected by name)."""
    from app.services import os_sandbox

    os.environ[os_sandbox.WRITE_FOLDERS_ENV] = str(tmp_path_factory.getbasetemp().resolve())


@pytest.fixture(autouse=True)
def _isolate_assistant_state(tmp_path, monkeypatch):
    """The AI assistant's state (#179) lives under ``~/.psyneuview`` by default:
    the review state, previous versions of files it wrote, and its log. Every
    test gets its own, so no test writes there."""
    # Beside the test's folder, not in it: under the OS sandbox (#311) the
    # test folders are declared output folders, and on Linux a folder that
    # holds a protected path (the review state) can't have new files made
    # directly in it, which is where tests' models write their markers.
    state = _beside(tmp_path, "assistant-state")
    monkeypatch.setenv("PSYNEUVIEW_ASSISTANT_REVIEW_FILE", str(state / "review.json"))
    monkeypatch.setenv("PSYNEUVIEW_ASSISTANT_STATE_DIR", str(state))
    monkeypatch.setenv("PSYNEUVIEW_ASSISTANT_LOG", str(state / "log.jsonl"))


@pytest.fixture(autouse=True)
def _isolate_working_copies(tmp_path, monkeypatch):
    """Point every test at a throwaway working-copies folder (#1319).

    Opening a Reference Model, a Demo or a PsyNeuLink Example writes a working
    copy. That used to land in ``backend/`` (untidy, but inside the checkout);
    now it goes to ``~/.psyneuview/working-copies`` — the developer's real
    home — unless redirected. A test about the default location itself can
    still ``delenv`` this and patch ``Path.home``.
    """
    from app.services.working_copies import WORKING_DIR_ENV

    monkeypatch.setenv(WORKING_DIR_ENV, str(tmp_path / "working-copies"))
    yield


@pytest.fixture(autouse=True)
def _isolate_managed_layouts(tmp_path, monkeypatch):
    """Point every test at a throwaway layouts folder (#1321).

    A layout saved for a model inside a managed clone or a read-only
    PsyNeuLink install goes to ``~/.psyneuview/layouts`` — the developer's
    real home — unless redirected. While the variable is set the startup
    migration is also off, so no test can move real files into a temp dir.
    A test about the default location itself can still ``delenv`` this and
    patch ``Path.home``.
    """
    from app.services.managed_layouts import LAYOUTS_DIR_ENV

    monkeypatch.setenv(LAYOUTS_DIR_ENV, str(tmp_path / "layouts"))
    yield


@pytest.fixture(autouse=True)
def _isolate_examples_status(tmp_path, monkeypatch):
    """Point every test at a throwaway cache folder (#175).

    The PsyNeuLink examples' load status is kept under
    ``~/.psyneuview/cache`` — the developer's real home — unless redirected,
    and what this process remembers is dropped so one test's result can't
    answer another's.
    """
    from app.services import examples_status

    monkeypatch.setenv(examples_status.CACHE_DIR_ENV, str(tmp_path / "cache"))
    examples_status.forget_all()
    yield
    examples_status.forget_all()


@pytest.fixture(autouse=True, scope="session")
def _disable_show_graph():
    # Library model files (e.g. GilzenratModel.py) call Composition.show_graph()
    # at module scope, which on macOS opens a Preview window via Graphviz and
    # blocks the suite indefinitely. Patch globally for the session.
    try:
        import psyneulink as pnl
    except ImportError:
        yield
        return
    original = pnl.Composition.show_graph
    pnl.Composition.show_graph = lambda self, *args, **kwargs: None
    try:
        yield original
    finally:
        pnl.Composition.show_graph = original


@pytest.fixture
def real_show_graph(_disable_show_graph, monkeypatch):
    """PsyNeuLink's own show_graph back for one test, which draws in this
    process the way the worker does: the worker keeps it off only while it
    loads a model file."""
    if _disable_show_graph is not None:
        import psyneulink as pnl
        monkeypatch.setattr(pnl.Composition, "show_graph", _disable_show_graph)


def clean_name(name: str) -> str:
    """Strip PsyNeuLink's -N instance suffix from a name."""
    return re.sub(r"-\d+$", "", name)


def find_node(nodes: list, base_name: str) -> dict:
    """Find a node whose name matches base_name (ignoring -N suffix)."""
    for n in nodes:
        if clean_name(n["name"]) == base_name:
            return n
    raise KeyError(f"Node '{base_name}' not found in {[n['name'] for n in nodes]}")


def find_projection(projections: list, base_name: str) -> dict:
    """Find a projection whose name matches base_name (ignoring -N suffix)."""
    for p in projections:
        if clean_name(p["name"]) == base_name:
            return p
    raise KeyError(f"Projection '{base_name}' not found")


#: Test files that exercise the assistant itself: run only with it on (#200).
#: With it off, tests/test_assistant_experimental.py proves it is absent.
ASSISTANT_ONLY = (
    "test_assistant_",
    "test_run_limits.py",
    # Runs while assistant-written files are tracked: fresh processes and the
    # OS sandbox apply only with the assistant on.
    "test_os_sandbox_routes.py",
)
ASSISTANT_ONLY_TESTS: tuple[str, ...] = ()


def pytest_collection_modifyitems(config, items):
    from app.services import experimental

    if experimental.started_on():
        return
    skip = pytest.mark.skip(reason="the experimental AI assistant is off in this run (PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=0)")
    for item in items:
        name = Path(str(item.fspath)).name
        if name == "test_assistant_experimental.py":
            continue
        if any(name.startswith(prefix) or name == prefix for prefix in ASSISTANT_ONLY):
            item.add_marker(skip)
        elif any(f"{name}::{item.name}" == t for t in ASSISTANT_ONLY_TESTS):
            item.add_marker(skip)


def pytest_configure(config):
    config.addinivalue_line(
        "markers", "default_scope: run with the assistant's default sandbox scope, not the stricter option (#518)")
    # The crash guard (#684): a run during which Python crashes (macOS writes a
    # crash report) fails, naming the test. See tests/crash_guard.py.
    try:
        from tests import crash_guard
    except ModuleNotFoundError:
        # A copy of this conftest run outside the backend folder (pytester).
        return
    crash_guard.register(config)
