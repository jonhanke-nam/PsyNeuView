"""Whether a model's file, written another way, is still the same model (#806).

Both texts are built in the model worker and described by ``model_facts``:
settings, weights, connections, scheduling conditions, stopping rules, the
controller, and what a short run from the same random seed gives. Nothing is
written to disk for it.
"""

from __future__ import annotations

import math
import re

from app.services import open_limits
from app.services.model_facts import MAX_PASSES, TRIALS

#: A run that isn't over by then is left out of the comparison.
RUN_SECONDS = 60
_EXAMPLES = 3
_NOT_THERE = object()


class NotTheSame(ValueError):
    """The other text is a different model: ``lines`` say what it loses."""

    #: Something more to say about the comparison: :data:`READS_ITSELF`.
    note: str | None = None

    def __init__(self, lines: list[str]):
        self.lines = lines
        super().__init__("The converted model wouldn't be the same as this one, so nothing was changed. "
                         "It can't keep: " + "; ".join(lines) + ".")
        #: The same, for a copy that wasn't saved.
        self.copy_message = ("The converted copy wouldn't be the same model as this one, so it wasn't saved. "
                             "It can't keep: " + "; ".join(lines) + ".")


#: PsyNeuLink's own names for a nested Composition's way in and out, and a connection's port.
_INTERNAL = re.compile(r" (Input|Output|Parameter)_CIM\b|(?<= → )(.*?): .*$")


def _few(names: list[str]) -> str:
    names = list(dict.fromkeys(_INTERNAL.sub(lambda m: m[2] or "", _INTERNAL.sub(lambda m: m[2] or "", n)) for n in names))
    more = len(names) - _EXAMPLES
    return ", ".join(names[:_EXAMPLES]) + (f" and {more} more" if more > 0 else "")


def _same(a, b) -> bool:
    if isinstance(a, float) or isinstance(b, float):
        try:
            return math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-12)
        except TypeError:
            return False
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(v, b[k]) for k, v in a.items())
    return a == b


def differences(before: dict, after: dict) -> list[str]:
    """What ``after`` doesn't have as ``before`` does, a line for each kind of thing."""
    missing: dict[str, list[str]] = {}
    changed: dict[str, list[str]] = {}

    def note(kind: str, what: str) -> None:
        changed.setdefault(kind, []).append(what)

    gone = before.keys() - after.keys()
    for part, settings in before.items():
        kind, name = part.split(" ", 1)
        if part not in after:
            missing.setdefault(kind, []).append(name)
            continue
        for setting in [*settings, *(s for s in after[part] if s not in settings)]:
            value = settings.get(setting, _NOT_THERE)
            if _same(value, after[part].get(setting, _NOT_THERE)):
                continue
            if value is _NOT_THERE and setting.startswith("role of "):
                continue  # a part it would add, or one by another name: said below
            if setting.startswith(("condition of ", "role of ")) and f"component {setting.split(' of ', 1)[1]}" in gone:
                continue  # said already: it isn't there by that name
            if setting.startswith("condition of "):
                note("the scheduling conditions of", setting.removeprefix("condition of "))
            elif setting.startswith("stopping rule for "):
                note("the stopping rules of", name)
            elif setting.startswith("role of "):
                note("the roles of", setting.removeprefix("role of "))
            elif setting == "components":
                # A new or renamed component is said below, by name. One the
                # model already has, put into or taken out of this
                # Composition, is said here.
                was = set(value) if isinstance(value, list) else set()
                now = after[part].get(setting)
                now = set(now) if isinstance(now, list) else set()
                moved = sorted(n for n in now - was if f"component {n}" in before)
                moved += sorted(n for n in was - now if f"component {n}" in after)
                if moved:
                    note("the components in", f"{name} ({', '.join(moved)})")
            elif kind == "projection" and setting in ("matrix", "function: matrix"):
                note("the weights of", name)
            elif setting == "type":
                note("the type of", f"{name} ({value})")
            elif setting == "controller":
                note("the controller of", name)
            elif setting.endswith(": code"):
                note("the Python function of", name)
            else:
                note("the settings of", f"{name} ({setting.split(': ')[-1]})")
    lines = []
    if found := missing.get("composition"):
        lines.append(f"the Composition {_few(found)}, by that name")
    if found := missing.get("component"):
        lines.append(f"the component{'s' if len(found) > 1 else ''} {_few(found)}, by that name")
    # A renamed component takes its ports and connections with it: say only the name.
    if not lines:
        if found := missing.get("projection"):
            lines.append(f"the connections {_few(found)}")
        if found := missing.get("port"):
            lines.append(f"the ports {_few(found)}")
    lines += [f"{kind} {_few(names)}" for kind, names in changed.items()]
    if not lines and (extra := [k.split(" ", 1)[1] for k in after if k not in before]):
        lines.append(f"the model without {_few(extra)}, which it would add")
    return lines


#: Said with the comparison of a model that reads its own file (#834).
READS_ITSELF = ("This model reads its own file, and both versions were built reading the file as it is now, "
                "so the check can't confirm that the added header leaves what it does unchanged.")

# Calls that get a module's own source, whatever file they are given.
_SOURCE_CALLS = frozenset({
    "getsource", "getsourcelines", "getsourcefile", "getfile", "findsource", "getlines", "getline",
    "get_source", "getmodule", "run_path",
})
# Calls that read a file.
_READ_CALLS = frozenset({
    "open", "read_text", "read_bytes", "read", "readlines", "readline", "getline", "getlines", "load", "loadtxt",
    "parse", "compile", "exec", "check_output", "Popen",  # not "run": every model runs its Composition
})
# Names for the module's own file.
_OWN_FILE = frozenset({"__file__", "__spec__", "__loader__", "__cached__"})


def reads_itself(source: str) -> bool:
    """Whether the model's code may read its own file (#834).

    Generous on purpose: a false alarm costs a sentence, a miss a change no
    one is told about. ``__file__`` used only to find the folder the model is
    in (``os.path.dirname(__file__)``, ``Path(__file__).parent``), to reach a
    file beside it, doesn't count.
    """
    import ast

    try:
        tree = ast.parse(source)
    except SyntaxError:
        return False
    parent: dict[ast.AST, ast.AST] = {}
    for node in ast.walk(tree):
        for child in ast.iter_child_nodes(node):
            parent[child] = node

    def name_of(call: ast.Call) -> str | None:
        f = call.func
        return f.attr if isinstance(f, ast.Attribute) else getattr(f, "id", None)

    def only_its_folder(node: ast.AST) -> bool:
        at = parent.get(node)
        while at is not None and not isinstance(at, ast.stmt):
            if isinstance(at, ast.Call) and name_of(at) == "dirname":
                return True
            if isinstance(at, ast.Attribute) and at.attr in ("parent", "parents"):
                return True
            at = parent.get(at)
        return False

    calls = {name_of(n) for n in ast.walk(tree) if isinstance(n, ast.Call)}
    if calls & _SOURCE_CALLS:
        return True
    own = [n for n in ast.walk(tree)
           if (isinstance(n, ast.Name) and n.id in _OWN_FILE) or (isinstance(n, ast.Attribute) and n.attr in _OWN_FILE)]
    return bool(calls & _READ_CALLS) and any(not only_its_folder(n) for n in own)


def require_same(file_path: str, text: str, *, before_text: str | None = None, at: str | None = None) -> str:
    """Raise :class:`NotTheSame` unless ``text`` is the model that ``file_path``
    holds. Returns what was compared, in words for the person.

    A model that reads its own file sees the original in both builds, so for
    one the answer says the check can't confirm it (#834), on its ``note``
    when it is refused.
    """
    original = before_text
    if original is None:
        try:
            with open(file_path, encoding="utf-8") as f:
                original = f.read()
        except (OSError, UnicodeDecodeError):
            original = None
    note = READS_ITSELF if original is not None and reads_itself(original) else None
    try:
        compared = _require_same(file_path, text, before_text=before_text, at=at)
    except NotTheSame as e:
        if note:
            e.note = note
            e.args = (f"{e.args[0]} {note}",)
            e.copy_message = f"{e.copy_message} {note}"
        raise
    return f"{compared} {note}" if note else compared


def _require_same(file_path: str, text: str, *, before_text: str | None = None, at: str | None = None) -> str:
    """:func:`require_same`, without the note.

    ``before_text``: the model is that text in ``file_path``'s place, not the
    file as saved. ``at``: ``text`` is built where it is to be written, a copy's
    place (#806), so the copy is what is compared. Neither is written."""
    from app.services.sandbox import run_in_sandbox

    def facts(new: bool, run: bool) -> dict:
        if new:
            params = {"file_path": at or file_path, "text": text}
        else:
            params = {"file_path": file_path, **({"text": before_text} if before_text is not None else {})}
        return run_in_sandbox("model_facts", {**params, "run": run}, timeout=RUN_SECONDS if run else None)

    before = facts(new=False, run=False)
    if "parts" not in before:
        raise ValueError(f"the model can't be built as it is: {before.get('error')}")
    if not before["parts"]:
        raise ValueError("there is no Composition in this file, so there is nothing to convert.")
    after = facts(new=True, run=False)
    if "parts" not in after:
        raise NotTheSame([f"a model that runs (the converted file stops with: {after.get('error')})"])
    lines = differences(before["parts"], after["parts"])
    stops = after.get("problem") if not before.get("problem") else None
    if stops and lines:
        # What it then lacks follows from where it stops: say that, not the list.
        lines = [f"a model that builds (the converted file stops with {stops.get('type')}: {stops.get('message')})"]
    elif stops:
        lines = ["a file that runs to its end"]
    if lines:
        raise NotTheSame(lines)

    first, second = facts(new=False, run=True), facts(new=True, run=True)
    for reply in (first, second):
        if "runs" not in reply:
            why = "a short run didn't finish in time" if reply.get("open_stopped") == open_limits.TIME else "the short run couldn't be made"
            return f"Its settings were compared. Its results weren't: {why}."
    runs = first["runs"]
    if not _same(runs, second["runs"]):
        # Noise that no seed reaches differs between two runs of the same file too.
        if _same(runs, facts(new=False, run=True).get("runs")):
            raise NotTheSame(["the results of a short run"])
        return "Its settings were compared. Its results weren't: this model gives different results on every run."
    if any("stopped" in r for r in runs.values()):
        return f"Its settings were compared. Its results weren't: a trial doesn't end within {MAX_PASSES} passes."
    if any("failed" in r for r in runs.values()):
        return "Its settings were compared. Its results weren't: the short run stops with the same error in both."
    return f"Its settings, and its results in a run of {TRIALS} trials, are the same."
