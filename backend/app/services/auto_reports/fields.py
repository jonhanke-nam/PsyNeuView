"""The fixed list of what an automatic report may hold (#796).

Every fact is one of these types, and none of them is free text:

* a number within limits;
* one of a fixed set of words;
* text of a fixed shape (a version, a date, a Mac model, the random ID);
* :class:`~.published.Published`: words copied out of PsyNeuLink's or
  PsyNeuView's own published source. A plain string is refused, so a name or
  a message from someone's model can't get in by mistake.

``keep`` is the last step before a report is shown, and one day sent. What
isn't on the list, or doesn't fit its type, is left out. **Adding a fact**
means adding it here *and* to the copy in ``tests/test_auto_reports_fields.py``,
which is there so that nobody widens the list without meaning to. Raise
``LIST_VERSION`` too: people agreed to the list as it was.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from app.services.auto_reports.published import Published

#: Goes up whenever the list changes.
LIST_VERSION = 1


@dataclass(frozen=True)
class Number:
    low: float
    high: float
    whole: bool = True

    def keep(self, value):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        if not self.low <= value <= self.high:  # also refuses NaN
            return None
        return int(value) if self.whole else round(float(value), 1)


@dataclass(frozen=True)
class OneOf:
    words: tuple[str, ...]

    def keep(self, value):
        return value if isinstance(value, str) and value in self.words else None


@dataclass(frozen=True)
class Shape:
    """Text that must match ``pattern`` from end to end."""

    pattern: str

    def keep(self, value):
        return value if isinstance(value, str) and re.fullmatch(self.pattern, value, re.ASCII) else None


@dataclass(frozen=True)
class FromSource:
    """Words copied out of PsyNeuLink's or PsyNeuView's published source."""

    longest: int = 80

    def keep(self, value):
        return str(value)[: self.longest] if isinstance(value, Published) and value else None


@dataclass(frozen=True)
class Fact:
    name: str
    label: str
    type: object


@dataclass(frozen=True)
class Rows:
    """Up to ``most`` rows, each with the same facts."""

    facts: tuple[Fact, ...]
    most: int

    def keep(self, value):
        if not isinstance(value, (list, tuple)):
            return None
        return [_keep_facts(self.facts, row, []) for row in value[: self.most] if isinstance(row, dict)]


@dataclass(frozen=True)
class Group:
    name: str
    title: str
    #: The line in the question and in Settings.
    says: str
    facts: tuple[Fact, ...] = field(default=())


VERSION = Shape(r"\d{1,4}(\.\d{1,6}){1,3}([-.]?(a|b|rc|dev|post)\.?\d{1,6}){0,2}")
DOING = ("opening a model", "running a model", "learning", "drawing show_graph", "other")
PARTS = ("PsyNeuLink", "PsyNeuView", "the model", "Python", "another library", "other")
SIGNALS = ("SIGSEGV", "SIGBUS", "SIGILL", "SIGFPE", "SIGABRT", "SIGTRAP", "SIGSYS")

_COUNT = Number(0, 1_000_000)
_MB = Number(0, 10_000_000)
_MINUTE = Number(0, 1_000_000)
_SECONDS = Number(0, 100_000_000, whole=False)

_TIMES = (
    Fact("finished", "Finished", _COUNT),
    Fact("failed", "Failed", _COUNT),
    Fact("stopped", "Canceled", _COUNT),
    Fact("middle_seconds", "Middle time, in seconds", _SECONDS),
    Fact("longest_seconds", "Longest time, in seconds", _SECONDS),
)

FIELDS: tuple[Group, ...] = (
    Group(
        "report", "This report", "The day, and a random ID for this copy of PsyNeuView, which you can replace",
        (
            Fact("list_version", "Version of this list", Number(1, 1000)),
            Fact("install_id", "Random ID", Shape(r"[0-9a-f]{32}")),
            Fact("day", "Day", Shape(r"\d{4}-\d{2}-\d{2}")),
        ),
    ),
    Group(
        "versions", "Versions", "Versions of PsyNeuView, PsyNeuLink and Python",
        (
            Fact("psyneuview", "PsyNeuView", VERSION),
            Fact("psyneulink", "PsyNeuLink", VERSION),
            Fact("psyneulink_from", "PsyNeuLink is", OneOf(("an official release", "the development version", "another copy"))),
            Fact("python", "Python", VERSION),
            Fact("runs_in", "Runs in", OneOf(("the Mac app", "a browser"))),
        ),
    ),
    Group(
        "computer", "Computer", "The system and its version, Mac model, processor and memory size",
        (
            Fact("system", "System", OneOf(("macOS", "Linux", "Windows", "other"))),
            Fact("system_version", "System version", Shape(r"\d{1,4}(\.\d{1,4}){0,2}")),
            Fact("mac_model", "Mac model", Shape(r"(Mac|MacBookPro|MacBookAir|MacBook|Macmini|iMac|iMacPro|MacPro|VirtualMac)\d{1,3},\d{1,3}")),
            Fact("processor", "Processor", OneOf(("arm64", "x86_64", "other"))),
            Fact("processor_cores", "Processor cores", Number(1, 4096)),
            Fact("memory_gb", "Memory, in GB", Number(1, 100_000)),
        ),
    ),
    Group(
        "memory", "Memory over a session",
        "Memory and processor use since PsyNeuView started, with how many models were opened",
        (
            Fact("points", "Over time", Rows((
                Fact("minute", "Minute", _MINUTE),
                Fact("models_opened", "Models opened", _COUNT),
                Fact("server_mb", "Server, in MB", _MB),
                Fact("runner_mb", "Model runner, in MB", _MB),
                Fact("runner_number", "Model runner number", _COUNT),
                Fact("server_processor_seconds", "Server's processor time, in seconds", _SECONDS),
                Fact("runner_processor_seconds", "Model runner's processor time, in seconds", _SECONDS),
            ), most=120)),
        ),
    ),
    Group(
        "times", "Start and run times", "How long starting, running and learning took, and how each ended",
        (
            Fact("session_minutes", "Minutes since PsyNeuView started", _MINUTE),
            Fact("start_seconds", "Time to start, in seconds", _SECONDS),
            Fact("runs", "Runs", Rows(_TIMES, most=1)),
            Fact("learning", "Learning", Rows(_TIMES, most=1)),
        ),
    ),
    Group(
        "crashes", "Crashes", "Crashes: the kind, and what PsyNeuView was doing",
        (
            Fact("list", "Crashes", Rows((
                Fact("minute", "Minute", _MINUTE),
                Fact("kind", "Kind", OneOf(SIGNALS)),
                Fact("doing", "While", OneOf(DOING)),
            ), most=20)),
        ),
    ),
    Group(
        "errors", "Errors", "Errors: the kind, and where in PsyNeuLink's or PsyNeuView's own code",
        (
            Fact("list", "Errors", Rows((
                Fact("minute", "Minute", _MINUTE),
                Fact("times", "Times", _COUNT),
                Fact("doing", "While", OneOf(DOING)),
                Fact("raised_in", "Raised in", OneOf(PARTS)),
                Fact("type", "Type", FromSource(80)),
                Fact("wording", "Wording in the program's source", FromSource(300)),
                Fact("trace", "Where in the program", Rows((
                    Fact("file", "File", FromSource(160)),
                    Fact("line", "Line", Number(1, 1_000_000)),
                    Fact("function", "Function", FromSource(80)),
                ), most=60)),
            ), most=20)),
        ),
    ),
    Group(
        "use", "What is used", "Which features are used, as counts",
        (
            Fact("models_saved", "Models saved", _COUNT),
            Fact("edits", "Changes to a model", _COUNT),
            Fact("steps", "Steps through a run", _COUNT),
            Fact("menus", "Menu choices", _COUNT),
            Fact("buttons", "Buttons pressed", _COUNT),
            Fact("settings_changed", "Settings changed", _COUNT),
            Fact("walkthroughs_started", "Walkthroughs started", _COUNT),
            Fact("error_messages", "Error messages shown", _COUNT),
            Fact("tabs", "Tabs opened", Rows((
                Fact("tab", "Tab", OneOf(("Inspector", "Scheduler", "Run", "Learn", "History"))),
                Fact("times", "Times", _COUNT),
            ), most=5)),
        ),
    ),
)

#: Shown beside the list, wherever the list is shown.
NEVER: tuple[str, ...] = (
    "Your models: code, names, inputs, results and weights",
    "What an error says about your model, since it can quote your code or data",
    "Names and contents of files and folders",
    "Diary notes, dictation and AI assistant conversations",
    "Screenshots, names, email addresses, passwords and keys",
)


def _keep_facts(facts: tuple[Fact, ...], row: dict, problems: list[str], where: str = "") -> dict:
    known = {f.name for f in facts}
    problems += [f"{where}{name} is not on the list" for name in row if name not in known]
    out = {}
    for f in facts:
        if row.get(f.name) is None:
            continue
        kept = f.type.keep(row[f.name])
        if kept is None:
            problems.append(f"{where}{f.name} doesn't fit its type")
        else:
            out[f.name] = kept
    return out


def keep(report: dict) -> tuple[dict, list[str]]:
    """``report`` with only what is on the list, in the list's order, and what
    was left out (which facts, never their values)."""
    problems = [f"{name} is not on the list" for name in report if name not in {g.name for g in FIELDS}]
    out = {}
    for group in FIELDS:
        row = report.get(group.name)
        if isinstance(row, dict):
            out[group.name] = _keep_facts(group.facts, row, problems, f"{group.name}.")
    return out, problems


def names(facts: tuple[Fact, ...] | None = None, where: str = "") -> list[str]:
    """Every fact's full name, for the test that pins the list."""
    if facts is None:
        return [n for g in FIELDS for n in names(g.facts, f"{g.name}.")]
    out = []
    for f in facts:
        if isinstance(f.type, Rows):
            out += names(f.type.facts, f"{where}{f.name}[].")
        else:
            out.append(f"{where}{f.name}")
    return out


def _described(facts: tuple[Fact, ...]) -> list[dict]:
    return [
        {"name": f.name, "label": f.label, **({"rows": _described(f.type.facts)} if isinstance(f.type, Rows) else {})}
        for f in facts
    ]


def described() -> dict:
    """The list as the page shows it."""
    return {
        "version": LIST_VERSION,
        "groups": [{"name": g.name, "title": g.title, "says": g.says, "facts": _described(g.facts)} for g in FIELDS],
        "never": list(NEVER),
    }
