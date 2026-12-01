"""No code path can fork model execution on macOS (#458, #200).

On macOS a forked copy of a process that has imported PyTorch is aborted by
the Objective-C runtime ("Python quit unexpectedly"). With the experimental
AI assistant off, runs use the long-lived warm worker, which never forks.
With it on, macOS runs each task in a new interpreter (the pool, or the fork
server's ``posix_spawn``). This guard fails statically if any new way of
forking appears in ``backend/app``, or if the rules that keep macOS off the
one ``os.fork`` there change. Linux may fork.
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[1] / "app"

#: Calls and imports that give a forked copy of the running interpreter.
FORK_CALLS = {"fork", "forkpty", "set_start_method", "ProcessPoolExecutor"}
FORK_MODULES = ("multiprocessing", "concurrent.futures.process")


def _forks(py: Path) -> list[tuple[int, str]]:
    """Each fork-capable call or import in ``py``, by its code, never by
    words in a docstring or comment."""
    out = []
    for node in ast.walk(ast.parse(py.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Call):
            f = node.func
            name = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else ""
            if name in FORK_CALLS:
                out.append((node.lineno, ast.unparse(node)))
        elif isinstance(node, ast.Import):
            out += [(node.lineno, a.name) for a in node.names if a.name.startswith(FORK_MODULES)]
        elif isinstance(node, ast.ImportFrom) and (node.module or "").startswith(FORK_MODULES):
            out.append((node.lineno, node.module))
        elif isinstance(node, ast.ImportFrom) and node.module == "concurrent.futures":
            out += [(node.lineno, a.name) for a in node.names if a.name == "ProcessPoolExecutor"]
    return out


def test_the_only_fork_in_the_app_is_the_fork_servers_and_macos_never_takes_it():
    found = []
    for py in sorted(APP.rglob("*.py")):
        found += [(str(py.relative_to(APP)), n, code) for n, code in _forks(py)]
    assert [(f, c) for f, _, c in found] == [("services/sandbox_worker.py", "os.fork()")], found

    # That one fork sits in the `else` of `if fresh:`, where `fresh` is
    # `_children_start_fresh()`, in the fork server's loop.
    source = (APP / "services" / "sandbox_worker.py").read_text(encoding="utf-8")
    tree = ast.parse(source)
    fork_line = found[0][1]
    guarded = False
    for node in ast.walk(tree):
        if isinstance(node, ast.If) and isinstance(node.test, ast.Name) and node.test.id == "fresh":
            if any(getattr(n, "lineno", 0) == fork_line for stmt in node.orelse for n in ast.walk(stmt)):
                guarded = True
    assert guarded, "os.fork() must stay in the `else` of `if fresh:` (#458)"
    assert re.search(r"\n\s*fresh = _children_start_fresh\(\)", source)


def test_macos_children_always_start_fresh_and_macos_never_picks_the_fork_server(monkeypatch):
    from app.services import sandbox, sandbox_worker

    monkeypatch.setattr(sys, "platform", "darwin")
    assert sandbox_worker._children_start_fresh() is True
    assert sandbox.fork_is_usable() is False
    monkeypatch.delenv("PSYNEUVIEW_WORKER_ISOLATION", raising=False)
    assert sandbox.isolation_mode() == "pool"


def test_learn_jobs_and_the_one_shot_fallback_start_new_interpreters():
    """Jobs and the cold fallback are `subprocess` launches of a new
    interpreter, never a fork of the server."""
    for rel in ("services/jobs.py", "services/sandbox.py", "services/bounded_run.py"):
        text = (APP / rel).read_text(encoding="utf-8")
        assert "os.fork" not in text, rel
