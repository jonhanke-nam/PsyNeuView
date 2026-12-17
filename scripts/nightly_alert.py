#!/usr/bin/env python3
"""Say on one GitHub issue when the nightly check against PsyNeuLink needs a look (#790).

    python3 scripts/nightly_alert.py              # look, and update the issue
    python3 scripts/nightly_alert.py --dry-run    # look, and print what it would do
    python3 scripts/nightly_alert.py --dry-run --as-of 2026-12-15T13:43:00Z

Looks at the scheduled runs of backend-tests-pip.yml on devel and compares the
latest with what the issue last said:

    failed     it failed, was cancelled, ran out of time or tested nothing
    missing    no run started in the last MISSING_AFTER
    unfinished it started more than UNFINISHED_AFTER ago and hasn't finished
    good       it passed

A problem opens the issue, or updates it and comments when something new is
wrong; a good run after a problem is noted there too. There is only ever one
issue: if it was closed, it is reopened. It is never closed from here.

Safe to run any number of times: when nothing changed since the issue's last
update, it does nothing. So .github/workflows/nightly-alert.yml calls it after
each nightly run, on its own daily schedule, and on every merge to devel.

Commit messages, package names and test output come from outside. They are
only ever shown in a code block, through clean(), so they can't mention
anyone, link to anyone's issue or change the page; nothing here goes through a
shell. Needs `gh`, with GH_TOKEN set.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

WORKFLOW = "backend-tests-pip.yml"
BRANCH = "devel"
PNL_REPO = "PrincetonUniversity/PsyNeuLink"
BOT = "github-actions[bot]"
TITLE = "Nightly check against PsyNeuLink"

# The nightly starts at 07:17 UTC, up to two hours late when GitHub is busy.
# nightly-alert.yml looks at 13:43 UTC, so a missed night is at least 28 h old.
MISSING_AFTER = timedelta(hours=28)
UNFINISHED_AFTER = timedelta(hours=5)

MAX_TESTS = 25
MAX_COMMITS = 30
MAX_PACKAGES = 30

PROBLEMS = ("failed", "missing", "unfinished")


# ── Text from outside ────────────────────────────────────────────────────

_ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
_ZERO_WIDTH_SPACE = "​"


def clean(text: str, limit: int = 140) -> str:
    """One harmless line, for use inside a code block."""
    text = _ANSI.sub("", str(text))
    text = "".join(c if c.isprintable() else " " for c in text)
    text = " ".join(text.split())
    if len(text) > limit:
        text = text[: limit - 1] + "…"
    # A code block already stops mentions and links. These hold if the text
    # ever ends up outside one, e.g. in an e-mail or a copied comment.
    text = text.replace("`", "'").replace("~~~", "~ ~ ~").replace("<!--", "< !--")
    text = re.sub(r"([@#])(?=\w)", r"\1" + _ZERO_WIDTH_SPACE, text)
    return re.sub(r"(?i)(github\.com)/", r"\1" + _ZERO_WIDTH_SPACE + "/", text)


def block(lines: list[str]) -> str:
    return "```text\n" + "\n".join(lines) + "\n```"


# ── What the night looked like ───────────────────────────────────────────


@dataclass
class Leg:
    """One job of the run: a PsyNeuLink the suite ran against, or a side job."""

    name: str                      # "devel", "pinned", or the job's own name
    on_psyneulink: bool
    conclusion: str
    stopped_at: str = ""           # the first step that didn't succeed
    tests: list[str] = field(default_factory=list)


@dataclass
class Night:
    status: str                    # good | failed | missing | unfinished
    run: dict | None = None        # the run this is about; for missing, the last one there was
    legs: list[Leg] = field(default_factory=list)
    versions: dict[str, str] = field(default_factory=dict)  # leg → PsyNeuLink version or commit
    last_good: dict | None = None
    nights: int = 1                # scheduled runs in a row without a good one
    since: str = ""                # the first of them
    commits: list[tuple[str, str]] | None = None  # PsyNeuLink's, newest first; None: couldn't tell
    commits_total: int = 0
    commits_url: str = ""
    packages: list[str] | None = None

    @property
    def bad_legs(self) -> list[Leg]:
        return [leg for leg in self.legs if leg.conclusion not in ("success", "skipped", "neutral")]

    def signature(self) -> str:
        """Changes when something new is wrong, so the same failure every
        night updates the issue without another notification."""
        what = sorted([leg.name, leg.conclusion, leg.stopped_at, *sorted(leg.tests)] for leg in self.bad_legs)
        return hashlib.sha256(json.dumps([self.status, what]).encode()).hexdigest()[:12]


def _when(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def _day(text: str) -> str:
    return _when(text).strftime("%Y-%m-%d")


def status_of(runs: list[dict], now: datetime) -> str | None:
    """The state of the newest of ``runs`` (newest first); None while one is going."""
    if not runs or now - _when(runs[0]["created_at"]) > MISSING_AFTER:
        return "missing"
    if runs[0]["status"] != "completed":
        started = _when(runs[0].get("run_started_at") or runs[0]["created_at"])
        return "unfinished" if now - started > UNFINISHED_AFTER else None
    return "good" if runs[0]["conclusion"] == "success" else "failed"


def failed_tests(log: str) -> list[str]:
    """The tests in pytest's short summary (``-ra``), without their messages."""
    found = []
    for line in log.splitlines():
        line = _ANSI.sub("", line)
        m = re.match(r"(?:\d{4}-\d\d-\d\dT[\d:.]+Z )?(?:FAILED|ERROR) (tests/\S+?\.py\S*(?: ?\[.*?\])?)(?: - |$)", line)
        if m and m[1] not in found:
            found.append(m[1])
    return found


def freeze_versions(text: str) -> dict[str, str]:
    """``pip freeze`` as {package: version}; for one from git, its commit."""
    found = {}
    for line in text.splitlines():
        if m := re.match(r"([A-Za-z0-9._-]+)==(\S+)$", line):
            found[m[1].lower()] = m[2]
        elif m := re.match(r"([A-Za-z0-9._-]+) @ git\+https://\S+@([0-9a-f]{40})$", line):
            found[m[1].lower()] = m[2]
    return found


def package_changes(before: dict[str, str], after: dict[str, str]) -> list[str]:
    lines = []
    for name in sorted(before.keys() | after.keys()):
        old, new = before.get(name), after.get(name)
        if old != new and name != "psyneulink":
            lines.append(f"{name} {old or '(not installed)'} → {new or '(no longer installed)'}")
    return lines


# ── GitHub ───────────────────────────────────────────────────────────────


class GitHub:
    """`gh api`, without a shell."""

    def __init__(self, repo: str):
        self.repo = repo

    def call(self, path: str, method: str = "GET", body: dict | None = None) -> bytes:
        cmd = ["gh", "api", "--method", method, path]
        if body is not None:
            cmd += ["--input", "-"]
        done = subprocess.run(cmd, input=json.dumps(body).encode() if body is not None else None,
                              capture_output=True, timeout=120)
        if done.returncode:
            raise RuntimeError(f"gh api {method} {path}: {done.stderr.decode(errors='replace').strip()}")
        return done.stdout

    def get(self, path: str):
        return json.loads(self.call(path))

    def runs(self) -> list[dict]:
        return self.get(f"repos/{self.repo}/actions/workflows/{WORKFLOW}/runs"
                        f"?event=schedule&branch={BRANCH}&per_page=60")["workflow_runs"]

    def legs(self, run: dict) -> list[Leg]:
        legs = []
        for job in self.get(f"repos/{self.repo}/actions/runs/{run['id']}/jobs?per_page=100")["jobs"]:
            m = re.search(r"PsyNeuLink ([\w.+-]+)\)$", job["name"])
            leg = Leg(m[1] if m else job["name"], bool(m), job["conclusion"] or job["status"])
            if leg.conclusion not in ("success", "skipped", "neutral"):
                leg.stopped_at = next((s["name"] for s in job.get("steps") or []
                                       if s.get("conclusion") not in (None, "success", "skipped")), "")
                try:
                    leg.tests = failed_tests(
                        self.call(f"repos/{self.repo}/actions/jobs/{job['id']}/logs").decode(errors="replace"))
                except RuntimeError as exc:  # no log yet, or it has expired
                    print(f"No log for {job['name']}: {exc}", file=sys.stderr)
            legs.append(leg)
        return legs

    def freezes(self, run: dict) -> dict[str, dict[str, str]]:
        """What each leg installed, from its pip-freeze artifact."""
        found = {}
        try:
            artifacts = self.get(f"repos/{self.repo}/actions/runs/{run['id']}/artifacts?per_page=100")["artifacts"]
        except RuntimeError as exc:  # the alert matters more than the comparison
            print(f"Can't list the artifacts of run {run['id']}: {exc}", file=sys.stderr)
            return found
        for a in artifacts:
            if not a["name"].startswith("pip-freeze-") or a["expired"]:
                continue
            try:
                with zipfile.ZipFile(io.BytesIO(self.call(
                        f"repos/{self.repo}/actions/artifacts/{a['id']}/zip"))) as z, \
                        z.open("pip-freeze.txt") as f:
                    found[a["name"].removeprefix("pip-freeze-")] = freeze_versions(
                        f.read(1_000_000).decode(errors="replace"))
            except (RuntimeError, KeyError, zipfile.BadZipFile) as exc:
                print(f"Can't read {a['name']}: {exc}", file=sys.stderr)
        return found

    def psyneulink_commits(self, old: str, new: str) -> tuple[int, list[tuple[str, str]]]:
        """How many, and the newest of them with their first lines, newest first."""
        data = self.get(f"repos/{PNL_REPO}/compare/{old}...{new}")
        commits = [(c["sha"][:10], (c["commit"]["message"] or "").split("\n")[0]) for c in data["commits"]]
        return data["total_commits"], commits[::-1]

    def issue(self) -> dict | None:
        """Our issue, open or closed. Anyone can open an issue here, so only
        one the bot opened counts."""
        page = 1
        while True:
            items = self.get(f"repos/{self.repo}/issues?state=all&creator=github-actions%5Bbot%5D"
                             f"&sort=created&direction=asc&per_page=100&page={page}")
            for item in items:
                # By title too, in case someone edited the state out of it.
                if (item["user"]["login"] == BOT and "pull_request" not in item
                        and (read_state(item["body"]) is not None or item["title"].startswith(TITLE))):
                    return item
            if len(items) < 100:
                return None
            page += 1


def look(gh: GitHub, now: datetime) -> Night | None:
    """The latest night, with everything the issue says about it."""
    runs = [r for r in gh.runs() if _when(r["created_at"]) <= now]
    status = status_of(runs, now)
    if status is None:
        return None
    night = Night(status, run=runs[0] if runs else None)
    if status in ("good", "failed"):
        night.legs = gh.legs(runs[0])
        tested = [leg for leg in night.legs if leg.on_psyneulink and leg.conclusion == "success"]
        if status == "good" and not tested:
            night.status = "failed"  # green, but every test job was skipped
    freezes = gh.freezes(runs[0]) if status != "missing" else {}
    night.versions = {leg: f["psyneulink"] for leg, f in freezes.items() if "psyneulink" in f}
    if night.status == "good":
        return night

    for i, run in enumerate(runs[1:] if status != "missing" else runs, 1):
        if run["conclusion"] == "success":
            night.last_good = run
            break
        night.nights, night.since = i + 1, run["created_at"]
    if status != "missing":
        night.since = night.since or runs[0]["created_at"]
    if night.status == "failed" and night.last_good:
        before = gh.freezes(night.last_good)
        old, new = (f.get("devel", {}).get("psyneulink", "") for f in (before, freezes))
        if re.fullmatch(r"[0-9a-f]{40}", old) and re.fullmatch(r"[0-9a-f]{40}", new):
            night.commits_url = f"https://github.com/{PNL_REPO}/compare/{old[:10]}...{new[:10]}"
            if old == new:
                night.commits = []
            else:
                try:
                    night.commits_total, night.commits = gh.psyneulink_commits(old, new)
                except RuntimeError as exc:
                    print(f"Can't list PsyNeuLink's commits: {exc}", file=sys.stderr)
        both = [leg for leg in freezes if leg in before]
        if both:
            leg = "devel" if "devel" in both else both[0]
            night.packages = package_changes(before[leg], freezes[leg])
    return night


# ── The issue ────────────────────────────────────────────────────────────


def _version(v: str) -> str:
    return f"commit {v[:10]}" if re.fullmatch(r"[0-9a-f]{40}", v) else clean(v, 40)


def _on(night: Night, leg: Leg) -> str:
    if not leg.on_psyneulink:
        return f"`{clean(leg.name, 80)}`"
    v = night.versions.get(leg.name)
    # A leg named for its version ("0.20.2.0") needn't say it twice.
    return f"PsyNeuLink {leg.name}" + (f" ({_version(v)})" if v and v != leg.name else "")


def _and(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def headline(night: Night) -> str:
    """One sentence: what happened."""
    if night.status == "missing":
        last = f"The last one started on {_day(night.run['created_at'])}." if night.run else "There has been none."
        return f"The nightly check hasn't run. {last}"
    day = _day(night.run["created_at"])
    if night.status == "unfinished":
        return f"The nightly check of {day} started but hasn't finished."
    if night.status == "good":
        on = [_on(night, leg) for leg in night.legs if leg.on_psyneulink and leg.conclusion == "success"]
        return f"The nightly check is good again: on {day} it passed on {_and(on)}."
    if not night.bad_legs:
        if night.run["conclusion"] == "success":
            return f"The nightly check of {day} ran no tests."
        return f"The nightly check of {day} didn't start properly ({clean(night.run['conclusion'] or 'no result', 30)})."
    on = _and([_on(night, leg) for leg in night.bad_legs])
    if all(leg.conclusion == "cancelled" for leg in night.bad_legs):
        return f"The nightly check of {day} was cancelled or ran out of time, on {on}."
    return f"The nightly check of {day} failed on {on}."


def _failures(night: Night) -> list[str]:
    """What failed, with legs that failed the same way told once."""
    groups: dict[tuple, list[Leg]] = {}
    for leg in night.bad_legs:
        groups.setdefault((leg.conclusion, leg.stopped_at, tuple(leg.tests)), []).append(leg)
    out = []
    for (conclusion, step, tests), legs in groups.items():
        on = "On " + _and([_on(night, leg) for leg in legs])
        verb = "was stopped (cancelled, or out of time)" if conclusion == "cancelled" else "failed"
        where = f" at the step `{clean(step, 80)}`" if step else ""
        if tests:
            n = len(tests)
            if conclusion == "cancelled":
                out.append(f"{on}: it {verb}{where}, after {n} test{'s' * (n != 1)} had failed:")
            else:
                out.append(f"{on}: {n} test{'s' * (n != 1)} failed:")
            lines = [clean(t) for t in tests[:MAX_TESTS]]
            if n > MAX_TESTS:
                lines.append(f"… and {n - MAX_TESTS} more")
            out.append(block(lines))
        else:
            out.append(f"{on}: it {verb}{where}. No test is named in the log.")
    return out


def _hint(night: Night) -> str:
    ran = [leg for leg in night.legs if leg.on_psyneulink]
    bad = [leg.name for leg in ran if leg in night.bad_legs]
    if len(ran) < 2 or not bad:
        return ""
    if len(bad) == len(ran):
        if not any(leg.tests for leg in ran):
            return ""  # stopped before the tests: the steps above say where
        if len({tuple(leg.tests) for leg in ran}) == 1:
            return ("It failed the same way on every PsyNeuLink, so PsyNeuLink's newest commits are probably not "
                    "the cause. Look at the Python packages and at PsyNeuView first.")
        return "It failed on every PsyNeuLink, but not in the same way."
    if bad == ["devel"]:
        return "Only PsyNeuLink devel failed, so one of its commits below is the likely cause."
    return ""


def _since_last_good(night: Night) -> list[str]:
    good = night.last_good
    if not good:
        return ["No earlier good run was found, so there is nothing to compare with."]
    out = [f"### Changed since the last good run ({_day(good['created_at'])})"]
    if night.commits is None:
        out.append("**PsyNeuLink devel:** its commits couldn't be worked out."
                   + (f" [Compare]({night.commits_url})" if night.commits_url else ""))
    elif not night.commits:
        out.append("**PsyNeuLink devel:** no new commits.")
    else:
        n = night.commits_total
        out.append(f"**PsyNeuLink devel:** {n} new commit{'s' * (n != 1)} ([compare]({night.commits_url})), newest first:")
        lines = [f"{sha} {clean(message, 110)}" for sha, message in night.commits[:MAX_COMMITS]]
        if n > len(lines):
            lines.append(f"… and {n - len(lines)} more")
        out.append(block(lines))
    if night.packages is None:
        out.append("**Python packages:** couldn't be compared.")
    elif not night.packages:
        out.append("**Python packages:** the same versions.")
    else:
        n = len(night.packages)
        lines = [clean(p) for p in night.packages[:MAX_PACKAGES]]
        if n > MAX_PACKAGES:
            lines.append(f"… and {n - MAX_PACKAGES} more")
        out += [f"**Python packages:** {n} changed:", block(lines)]
    old, new = good["head_sha"], night.run["head_sha"]
    if old == new:
        out.append(f"**PsyNeuView:** the same commit ({new[:10]}).")
    else:
        url = "/".join(night.run["html_url"].split("/")[:5])
        out.append(f"**PsyNeuView:** [its changes]({url}/compare/{old[:10]}...{new[:10]}).")
    return out


def state_line(night: Night) -> str:
    state = {"status": night.status, "run": night.run["id"] if night.run else None,
             "attempt": (night.run or {}).get("run_attempt", 1), "signature": night.signature()}
    return f"<!-- nightly-alert {json.dumps(state)} -->"


def read_state(body: str | None) -> dict | None:
    """What the issue last said; None if it isn't ours. Only at the very top,
    where nothing from outside can put one."""
    m = re.match(r"<!-- nightly-alert (\{[^\n]*\}) -->", body or "")
    if not m:
        return None
    try:
        return json.loads(m[1])
    except ValueError:
        return {}


def body(night: Night) -> str:
    out = [state_line(night), f"**{headline(night)}**"]
    if night.status == "good":
        out.append("If nothing is left to do here, this issue can be closed. If the check fails again, it is reopened.")
    if night.status == "missing":
        out.append("GitHub turns a repository's schedules off after 60 days without activity, and skips some when it "
                   f"is very busy. Open [the workflow](https://github.com/{os.environ.get('GITHUB_REPOSITORY', '')}"
                   f"/actions/workflows/{WORKFLOW}); if it is disabled, choose \"Enable workflow\" there. "
                   "\"Run workflow\" starts a run now, but this issue waits for a scheduled one to pass.")
    if night.status == "failed":
        if night.nights > 1:
            out.append(f"It has been {night.nights} nights in a row, since {_day(night.since)}.")
        out += _failures(night)
        if hint := _hint(night):
            out.append(hint)
        out += _since_last_good(night)
    if night.run:
        out.append(f"[{'The last run' if night.status == 'missing' else 'The run'}]({night.run['html_url']})")
    out.append("---\nThis check runs our backend tests every night with the newest Python packages and PsyNeuLink's "
               "newest code (`backend-tests-pip.yml`). This issue is kept up to date by `nightly-alert.yml`, "
               "which never closes it (#790).")
    return "\n\n".join(out)


def title(night: Night) -> str:
    return f"{TITLE}: " + {"good": "good again", "failed": "failing", "missing": "not running",
                           "unfinished": "not finishing"}[night.status]


def plan(night: Night, issue: dict | None) -> list[tuple[str, dict]]:
    """What to do, as ("create" | "comment" | "edit", fields) in order."""
    problem = night.status in PROBLEMS
    fields = {"title": title(night), "body": body(night)}
    if issue is None:
        return [("create", fields)] if problem else []
    said = read_state(issue["body"]) or {}
    if said.get("status") == "good" and not problem:
        return []
    now_says = read_state(fields["body"])
    closed = issue["state"] == "closed"
    if said == now_says:
        return []
    actions = []
    if problem and closed:
        fields["state"] = "open"
    if not problem or closed or said.get("signature") != now_says["signature"]:
        link = f" [The run]({night.run['html_url']})" if night.run and night.status != "missing" else ""
        more = "" if not problem else " The details are in the description above."
        actions.append(("comment", {"body": headline(night) + link + more}))
    return actions + [("edit", fields)]


def apply(gh: GitHub, issue: dict | None, actions: list[tuple[str, dict]]) -> None:
    issues = f"repos/{gh.repo}/issues"
    for what, fields in actions:
        if what == "create":
            # Assigned, so the owner is told whatever they watch.
            fields = {**fields, "labels": ["testing"], "assignees": [gh.repo.split("/")[0]]}
            made = json.loads(gh.call(issues, "POST", fields))
            print(f"Opened {made['html_url']}")
        elif what == "comment":
            gh.call(f"{issues}/{issue['number']}/comments", "POST", fields)
            print(f"Commented on #{issue['number']}")
        else:
            gh.call(f"{issues}/{issue['number']}", "PATCH", fields)
            print(f"Updated #{issue['number']}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "jonhanke-nam/PsyNeuView"))
    parser.add_argument("--dry-run", action="store_true", help="print what it would do, and change nothing")
    parser.add_argument("--as-of", type=_when, help="pretend it is this time, with --dry-run")
    args = parser.parse_args(argv)
    if args.as_of and not args.dry_run:
        parser.error("--as-of needs --dry-run")
    os.environ.setdefault("GITHUB_REPOSITORY", args.repo)

    gh = GitHub(args.repo)
    night = look(gh, args.as_of or datetime.now(timezone.utc))
    if night is None:
        print("The nightly run is still going.")
        return 0
    print(headline(night))
    issue = gh.issue()
    actions = plan(night, issue)
    if not actions:
        print("Nothing new to say.")
    elif args.dry_run:
        for what, fields in actions:
            print(f"\n=== Would {what} {'the issue' if issue is None else '#' + str(issue['number'])} ===")
            for key, value in fields.items():
                print(f"--- {key} ---\n{value}")
    else:
        apply(gh, issue, actions)
    return 0


if __name__ == "__main__":
    sys.exit(main())
