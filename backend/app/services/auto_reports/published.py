"""What PsyNeuLink's and PsyNeuView's own published source says (#796).

An error's message can quote a person's code, names or data, and cleaning can
miss some of it. So an automatic report never holds the message. It holds
what can be **read out of the published program** at the place that raised it:
the file, the line, the function and the words written there. A line like ::

    raise MechanismError(f"{self.name} needs {n} inputs")

gives "… needs … inputs": the program's words, with a gap for each value.

Nothing is taken from the error itself. Its claims (a file, a line, a class)
are only looked up, and left out unless the published source agrees, so a model
that makes up an error, or a class called after a person, adds nothing.

"Published" is checked too, because people edit PsyNeuLink:

* an official release: the file still matches the checksum it came with;
* PsyNeuView's managed copy of PrincetonUniversity/PsyNeuLink, or a checkout of
  PsyNeuView: on a commit that is on the public branch, and the file unchanged;
* the PsyNeuView included in the Mac app.

Anything else, such as a person's own PsyNeuLink checkout or fork, isn't named.
Every git command here reads the folder on this computer and contacts nobody.
"""

from __future__ import annotations

import ast
import base64
import builtins
import hashlib
import logging
import re
from functools import lru_cache
from importlib.metadata import PackageNotFoundError, distribution
from pathlib import Path

logger = logging.getLogger(__name__)

PSYNEULINK_REPO = "princetonuniversity/psyneulink"
PSYNEUVIEW_REPO = "jonhanke-nam/psyneuview"
_BRANCHES = ("devel", "master", "main")
_GAP = "…"
_REL = re.compile(r"(psyneulink|app)(/\w+)+\.py", re.ASCII)


class Published(str):
    """Words copied out of published source. Made only in this module."""

    __slots__ = ()


# ── Is the file as it was published? ──────────────────────────────────


def _in_release(rel: str) -> Path | None:
    """The file in an official PsyNeuLink release, if it matches its checksum."""
    try:
        dist = distribution("psyneulink")
    except PackageNotFoundError:
        return None
    if dist.read_text("direct_url.json") is not None:
        return None  # not from PyPI
    for f in dist.files or ():
        if str(f) == rel and f.hash is not None and f.hash.mode == "sha256":
            path = Path(str(dist.locate_file(f)))
            digest = hashlib.sha256(path.read_bytes()).digest()
            return path if base64.urlsafe_b64encode(digest).rstrip(b"=").decode() == f.hash.value else None
    return None


def _in_public_checkout(root: Path, rel: str, repo: str) -> Path | None:
    """The file in a checkout of ``repo``, if its commit is on the public
    branch (as last fetched) and the file is unchanged. Local git only."""
    from app.services.running_from import _git, is_checkout

    if not is_checkout(root):
        return None
    code, url = _git(["config", "--get", "remote.origin.url"], root)
    m = re.search(r"github\.com[:/]+([\w.-]+/[\w.-]+?)(\.git)?/?$", url, re.ASCII) if code == 0 else None
    if m is None or m.group(1).lower() != repo:
        return None
    if _git(["ls-files", "--error-unmatch", "--", rel], root)[0] != 0:
        return None
    if _git(["diff", "--quiet", "--no-ext-diff", "HEAD", "--", rel], root)[0] != 0:
        return None
    on_public = any(
        _git(["merge-base", "--is-ancestor", "HEAD", f"refs/remotes/origin/{b}"], root)[0] == 0 for b in _BRANCHES
    )
    return root / rel if on_public else None


_checked: dict[str, Path | None] = {}


def check_again() -> None:
    """Forget which files were as published: called before each report."""
    _checked.clear()


def published_file(rel: str) -> Path | None:
    """The file a frame names (``psyneulink/core/…``, ``app/services/…``), if
    this install's copy is as published; else None. Checked once per report."""
    if not isinstance(rel, str) or not _REL.fullmatch(rel):
        return None
    if rel not in _checked:
        _checked[rel] = _find(rel)
    return _checked[rel]


def _find(rel: str) -> Path | None:
    try:
        if rel.startswith("app/"):
            from app.services import running_from

            root = running_from.repo_root()
            if running_from._kind(root, running_from._deployment()) == "included":
                path = root / "backend" / rel
                return path if path.is_file() else None
            return _in_public_checkout(root, f"backend/{rel}", PSYNEUVIEW_REPO)
        found = _in_release(rel)
        if found is not None:
            return found
        from app.services.clone_manager import is_managed_path
        from app.services.settings_info import active_psyneulink_package_dir

        package = active_psyneulink_package_dir()
        if package is None or not is_managed_path(package):
            return None
        return _in_public_checkout(package.parent, rel, PSYNEULINK_REPO)
    except Exception as e:  # noqa: BLE001 - not certain, so not named
        logger.info("Couldn't check a program file for the report: %s", type(e).__name__)
        return None


# ── What it says ──────────────────────────────────────────────────────


class _Source:
    """What is looked up in one published file."""

    def __init__(self, path: str):
        data = Path(path).read_bytes()
        self.lines = data.count(b"\n") + 1
        self.functions: list[ast.AST] = []
        self.raises: list[ast.AST] = []
        self.classes: set[str] = set()
        for n in ast.walk(ast.parse(data)):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                self.functions.append(n)
            elif isinstance(n, ast.Raise):
                self.raises.append(n)
            elif isinstance(n, ast.ClassDef):
                self.classes.add(n.name)


@lru_cache(maxsize=64)
def _read(path: str, _stamp: tuple[int, int]) -> _Source:
    return _Source(path)


def _source(rel: str) -> _Source | None:
    path = published_file(rel)
    if path is None:
        return None
    try:
        st = path.stat()
        return _read(str(path), (st.st_mtime_ns, st.st_size))
    except (OSError, SyntaxError, ValueError):
        return None


def _innermost(nodes: list[ast.AST], line: int) -> ast.AST | None:
    """The last one to start, of those that hold ``line``."""
    return max((n for n in nodes if n.lineno <= line <= n.end_lineno), key=lambda n: n.lineno, default=None)


def place(rel: str, line: int) -> dict | None:
    """``{"file", "line", "function"}`` read from the published file, or None."""
    source = _source(rel)
    if source is None or isinstance(line, bool) or not isinstance(line, int) or not 1 <= line <= source.lines:
        return None
    function = _innermost(source.functions, line)
    out: dict = {"file": Published(rel), "line": line}
    if function is not None:
        out["function"] = Published(function.name)
    return out


def _words(node: ast.AST) -> str:
    """The constant text of a message, with a gap for everything else."""
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(_words(v) for v in node.values)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        return _words(node.left) + _words(node.right)
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
        return re.sub(r"%(\(\w+\))?[-+ #0]*[\d.*]*[a-zA-Z]", _GAP, _words(node.left))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "format":
        return re.sub(r"\{[^{}]*\}", _GAP, _words(node.func.value))
    return _GAP


def wording(rel: str, line: int) -> Published | None:
    """The words the published source gives the error raised at this line, or
    None when it isn't a ``raise`` with words of its own."""
    from app.services.server_log import clean

    source = _source(rel)
    raised = _innermost(source.raises, line) if source is not None and isinstance(line, int) else None
    if raised is None or not isinstance(raised.exc, ast.Call):
        return None
    text = " ".join(_words(a) for a in raised.exc.args)
    text = re.sub(r"\s+", " ", re.sub(f"{_GAP}(\\s*{_GAP})+", _GAP, text)).strip()
    if not re.search(r"[A-Za-z]{2}", text):
        return None
    # The problem report's cleaning, for an address or a key. Every path counts
    # as the program's own (own=[""]): "array/list" in its words is no file.
    return Published(clean(text, own=[""]))


def error_type(module: str, name: str) -> Published | None:
    """An error class's name, if it is Python's own or defined in the
    published source of PsyNeuLink or PsyNeuView; else None."""
    if not isinstance(module, str) or not isinstance(name, str):
        return None
    if module == "builtins":
        found = vars(builtins).get(name)
        return Published(name) if isinstance(found, type) and issubclass(found, BaseException) else None
    rel = module.replace(".", "/")
    source = _source(f"{rel}.py") or _source(f"{rel}/__init__.py")
    return Published(name) if source is not None and name in source.classes else None
