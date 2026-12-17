"""The nightly check's alert (#790): when it speaks, what it says, that it
keeps to one issue, and that text from outside can't do anything there."""

import importlib.util
import io
import json
import re
import sys
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("nightly_alert", ROOT / "scripts" / "nightly_alert.py")
na = importlib.util.module_from_spec(spec)
sys.modules["nightly_alert"] = na
spec.loader.exec_module(na)

DAY = datetime(2026, 12, 15, 7, 29, tzinfo=timezone.utc)
LOOK = DAY.replace(hour=13, minute=43)
OLD, NEW, PIN = "a" * 40, "b" * 40, "c" * 40
JOB = "backend pytest (pip, newest versions, PsyNeuLink {})"


def a_run(n=0, conclusion="success", status="completed", **more):
    """The scheduled run of ``n`` nights ago."""
    at = (DAY - timedelta(days=n)).isoformat().replace("+00:00", "Z")
    return {"id": 1000 - n, "created_at": at, "run_started_at": at, "status": status, "conclusion": conclusion,
            "run_attempt": 1, "head_sha": "d" * 40, "html_url": f"https://github.com/o/r/actions/runs/{1000 - n}", **more}


class FakeGitHub(na.GitHub):
    """Answers from dictionaries, and keeps the issue as GitHub would."""

    def __init__(self, runs, jobs=None, freezes=None, commits=(), logs=None, issue=None):
        super().__init__("o/r")
        self._runs, self._jobs, self._freezes = runs, jobs or {}, freezes or {}
        self._commits, self._logs, self.kept = list(commits), logs or {}, issue
        self.writes = []

    def call(self, path, method="GET", body=None):
        if method != "GET":
            return self._write(path, method, body)
        if m := re.search(r"/jobs/(\d+)/logs$", path):
            return self._logs.get(int(m[1]), "").encode()
        if m := re.search(r"/artifacts/(\d+)/zip$", path):
            run, leg = divmod(int(m[1]), 10)
            data = io.BytesIO()
            with zipfile.ZipFile(data, "w") as z:
                z.writestr("pip-freeze.txt", self._freezes[run][leg][1])
            return data.getvalue()
        return json.dumps(self._read(path)).encode()

    def _read(self, path):
        if "/workflows/" in path:
            assert "event=schedule" in path and "branch=devel" in path
            return {"workflow_runs": self._runs}
        if m := re.search(r"/runs/(\d+)/jobs", path):
            return {"jobs": self._jobs.get(int(m[1]), [job("devel", 1), job("pinned", 2)])}
        if m := re.search(r"/runs/(\d+)/artifacts", path):
            run = int(m[1])
            return {"artifacts": [{"id": run * 10 + i, "name": f"pip-freeze-{leg}", "expired": False}
                                  for i, (leg, _) in enumerate(self._freezes.get(run, []))]}
        if "/compare/" in path:
            return {"total_commits": len(self._commits), "commits": [
                {"sha": f"{i:040x}", "commit": {"message": m}} for i, m in enumerate(self._commits, 1)]}
        if "/issues?" in path:
            stranger = {"number": 1, "user": {"login": "someone"}, "state": "open",
                        "body": '<!-- nightly-alert {"status": "good"} -->', "title": na.TITLE}
            other = {"number": 2, "user": {"login": na.BOT}, "state": "open", "body": "x", "title": "Docs drift"}
            return [stranger, other] + ([self.kept] if self.kept else [])
        raise AssertionError(path)

    def _write(self, path, method, body):
        self.writes.append((method, path, body))
        if method == "POST" and path.endswith("/issues"):
            assert self.kept is None, "a second issue"
            self.kept = {"number": 7, "user": {"login": na.BOT}, "state": "open", "html_url": "u", **body}
            return json.dumps(self.kept).encode()
        if method == "PATCH":
            assert path.endswith("/issues/7")
            self.kept.update(body)
        return b"{}"


def job(leg, id, conclusion="success", step="Run backend tests"):
    steps = [{"name": "Checkout", "conclusion": "success"}, {"name": step, "conclusion": conclusion}]
    return {"id": id, "name": JOB.format(leg), "conclusion": conclusion, "status": "completed", "steps": steps}


def freeze(pnl, **packages):
    return "\n".join([f"psyneulink @ git+https://github.com/{na.PNL_REPO}.git@{pnl}",
                      "leabra-psyneulink==0.3.2", *(f"{k}=={v}" for k, v in packages.items())])


def a_failure(tests=("tests/test_a.py::test_x",), commits=("Fix a thing",), issue=None, runs=None):
    """Last night failed on devel; the night before was good."""
    log = "\n".join(f"2026-12-15T08:08:19.1249650Z FAILED {t} - boom" for t in tests)
    return FakeGitHub(
        runs or [a_run(0, "failure"), a_run(1)], issue=issue, commits=commits, logs={1: log},
        jobs={1000: [job("devel", 1, "failure"), job("pinned", 2)]},
        freezes={1000: [("devel", freeze(NEW, numpy="2")), ("pinned", freeze(PIN))],
                 999: [("devel", freeze(OLD, numpy="1", httpx="1"))]})


def tell(gh, now=LOOK):
    """One look, as the workflow takes it. Returns the methods it wrote with."""
    gh.writes = []
    night = na.look(gh, now)
    if night:
        issue = gh.issue()
        na.apply(gh, issue, na.plan(night, issue))
    return [w[0] for w in gh.writes]


# ── When it speaks ───────────────────────────────────────────────────────


@pytest.mark.parametrize("runs, hours, expected", [
    ([a_run()], 6, "good"),
    ([a_run(0, "failure")], 6, "failed"),
    ([a_run(0, "cancelled")], 6, "failed"),
    ([a_run(0, "timed_out")], 6, "failed"),
    ([a_run(0, "startup_failure")], 6, "failed"),
    ([a_run(0, None, "in_progress")], 1, None),
    ([a_run(0, None, "queued")], 6, "unfinished"),
    ([a_run()], 25, "good"),      # tonight's hasn't started yet, or is late
    ([a_run()], 30.2, "missing"),  # the next day's 13:43 look
    ([a_run(0, "failure")], 30.2, "missing"),
    ([], 0, "missing"),
])
def test_status(runs, hours, expected):
    assert na.status_of(runs, DAY + timedelta(hours=hours)) == expected


def test_the_daily_look_catches_the_first_missed_night():
    """With the real times in the two workflows, and the nightly 2 h late the day before."""
    def cron(name):
        flow = yaml.safe_load((ROOT / ".github/workflows" / name).read_text())
        minute, hour, *_ = flow[True]["schedule"][0]["cron"].split()
        return timedelta(hours=int(hour), minutes=int(minute))
    midnight = DAY.replace(hour=0, minute=0)
    nightly, look = midnight + cron("backend-tests-pip.yml"), midnight + cron("nightly-alert.yml")
    late = {**a_run(), "created_at": (nightly + timedelta(hours=2)).isoformat()}
    assert na.status_of([late], look) == "good"
    assert na.status_of([late], look + timedelta(days=1)) == "missing"


def test_green_but_nothing_tested_is_a_problem():
    skipped = [{**job("devel", 1), "conclusion": "skipped"}]
    gh = FakeGitHub([a_run()], jobs={1000: skipped})
    assert tell(gh) == ["POST"]
    assert "ran no tests" in gh.kept["body"]


# ── One issue ────────────────────────────────────────────────────────────


def test_good_nights_say_nothing():
    assert tell(FakeGitHub([a_run()])) == []


def test_one_issue_through_failure_repeat_new_failure_recovery_and_close():
    gh = a_failure()
    assert tell(gh) == ["POST"]
    assert gh.kept["assignees"] == ["o"] and gh.kept["title"].endswith("failing")
    assert tell(gh) == [], "the same run again"

    def next_night(run, jobs=None, logs=None):
        gh._runs.insert(0, {**run, "id": gh._runs[0]["id"] + 1})
        gh._jobs[gh._runs[0]["id"]] = jobs or [job("devel", 1), job("pinned", 2)]
        gh._logs = logs or gh._logs

    bad = [job("devel", 1, "failure"), job("pinned", 2)]
    next_night(a_run(0, "failure"), bad)
    assert tell(gh) == ["PATCH"], "the same failure again: updated, no notification"
    assert "2 nights in a row" in gh.kept["body"]

    next_night(a_run(0, "failure"), bad, {1: "FAILED tests/test_b.py::test_new - x"})
    assert tell(gh) == ["POST", "PATCH"], "something new: a comment first, then the update"
    assert "test_new" in gh.kept["body"]

    next_night(a_run())
    assert tell(gh) == ["POST", "PATCH"]
    assert "good again" in gh.writes[0][2]["body"] and gh.kept["state"] == "open", "never closed from here"
    assert tell(gh) == []

    gh.kept["state"] = "closed"  # by the owner
    next_night(a_run())
    assert tell(gh) == [] and gh.kept["state"] == "closed"
    next_night(a_run(0, "failure"), bad)
    assert tell(gh) == ["POST", "PATCH"]
    assert gh.kept["state"] == "open", "reopened, not a second one"


def test_still_one_issue_when_its_description_was_rewritten():
    gh = a_failure()
    tell(gh)
    gh.kept["body"] = "my own notes"
    assert tell(gh) == ["POST", "PATCH"]


def test_never_ran_is_said_once():
    gh = FakeGitHub([a_run(2)])
    assert tell(gh) == ["POST"]
    assert "hasn't run" in gh.kept["body"] and "2026-12-13" in gh.kept["body"]
    assert tell(gh, LOOK + timedelta(days=1)) == []


def test_a_rerun_that_passes_counts():
    gh = a_failure()
    tell(gh)
    gh._runs[0].update(conclusion="success", run_attempt=2)
    gh._jobs = {}
    assert tell(gh) == ["POST", "PATCH"]
    assert gh.kept["title"].endswith("good again")


# ── What it says ─────────────────────────────────────────────────────────


def test_a_failure_says_what_where_and_what_changed():
    gh = a_failure(tests=("tests/test_a.py::test_x[a b]",), commits=("First", "Second\n\nbody"))
    tell(gh)
    text = gh.kept["body"]
    assert "failed on PsyNeuLink devel (commit bbbbbbbbbb)." in text
    assert "1 test failed" in text and "tests/test_a.py::test_x[a b]\n" in text
    assert "Only PsyNeuLink devel failed" in text
    assert "2 new commits" in text and text.index("Second") < text.index("First") and "body" not in text
    assert "httpx 1 → (no longer installed)" in text and "numpy 1 → 2" in text
    assert "https://github.com/o/r/actions/runs/1000" in text


def test_a_failure_on_every_psyneulink_points_elsewhere():
    gh = a_failure()
    gh._jobs[1000][1] = job("pinned", 2, "failure")
    gh._logs[2] = gh._logs[1]
    tell(gh)
    assert "probably not the cause" in gh.kept["body"]
    assert gh.kept["body"].count("tests/test_a.py::test_x") == 1, "told once for both"


def test_cancelled_and_failed_before_the_tests():
    gh = a_failure(tests=())
    gh._jobs[1000] = [job("devel", 1, "failure", "Install with venv + pip"), job("pinned", 2, "cancelled")]
    tell(gh)
    assert "On PsyNeuLink devel (commit bbbbbbbbbb): it failed at the step `Install with venv + pip`" in gh.kept["body"]
    assert "it was stopped (cancelled, or out of time)" in gh.kept["body"]
    assert "the same way" not in gh.kept["body"], "no test named on either says nothing about the cause"


def test_missing_artifacts_and_logs_dont_stop_the_alert(monkeypatch):
    gh = a_failure()
    real = gh.call

    def no_logs(path, method="GET", body=None):
        if path.endswith("/logs") or "/artifacts" in path:
            raise RuntimeError("HTTP 410")
        return real(path, method, body)
    monkeypatch.setattr(gh, "call", no_logs)
    assert tell(gh) == ["POST"]
    assert "couldn't be worked out" in gh.kept["body"] and "No test is named in the log" in gh.kept["body"]


# ── Text from outside ────────────────────────────────────────────────────

NASTY = [
    "Thanks @someone, fixes #3715 and PrincetonUniversity/PsyNeuLink#12",
    "```\n@everyone see https://github.com/PrincetonUniversity/PsyNeuLink/issues/3715",
    "``` ~~~ <!-- nightly-alert {} --> $(touch pwned) `id` '; rm -rf / #",
    "\x1b[31mred\x1b[0m ‮\u0000 line\r\nsecond",
    "x" * 5000,
]


@pytest.mark.parametrize("text", NASTY)
def test_clean_leaves_nothing_active(text):
    out = na.clean(text)
    assert len(out) < 200 and "\n" not in out and "`" not in out and "~~~" not in out and "<!--" not in out
    assert not re.search(r"[@#]\w", out) and "github.com/" not in out
    assert all(c.isprintable() or c == "​" for c in out)


def test_nasty_text_stays_in_its_code_block():
    gh = a_failure(tests=("tests/test_a.py::test_@me[``` #12 @you]",), commits=NASTY)
    tell(gh)
    text = gh.kept["body"]
    outside = re.sub(r"```text\n.*?\n```", "", text, flags=re.S)
    assert "```" not in outside
    for bit in ("someone", "everyone", "3715", "pwned", "@you"):
        assert bit not in outside
    assert not re.search(r"(?<!\w)@\w", text)
    assert na.read_state(text)["status"] == "failed", "the state is ours, not one from a commit message"


def test_links_go_to_our_repository_or_a_comparison_only():
    gh = a_failure(commits=NASTY)
    tell(gh)
    outside = re.sub(r"```text\n.*?\n```", "", gh.kept["body"], flags=re.S)
    urls = re.findall(r"https?://[^\s)]+", outside)
    assert urls
    for url in urls:
        assert url.startswith(("https://github.com/o/r/", f"https://github.com/{na.PNL_REPO}/compare/")), url


# ── The workflow ─────────────────────────────────────────────────────────


def test_the_workflow_watches_the_nightly_and_can_do_little():
    text = (ROOT / ".github/workflows/nightly-alert.yml").read_text()
    flow = yaml.safe_load(text)
    nightly = yaml.safe_load((ROOT / ".github/workflows" / na.WORKFLOW).read_text())
    assert flow[True]["workflow_run"]["workflows"] == [nightly["name"]], "renamed? then nothing starts the alert"
    assert flow["permissions"] == {}
    assert flow["jobs"]["alert"]["permissions"] == {"contents": "read", "actions": "read", "issues": "write"}
    assert "write" not in flow["jobs"]["dry-run"]["permissions"].values()
    for j in flow["jobs"].values():
        for step in j["steps"]:
            assert "${{" not in step.get("run", ""), "no event text in a shell"


def test_the_nightly_still_names_its_jobs_and_files_as_the_alert_reads_them():
    text = (ROOT / ".github/workflows" / na.WORKFLOW).read_text()
    assert "PsyNeuLink ${{ matrix.psyneulink }})\n" in text
    assert "name: pip-freeze-${{ matrix.psyneulink }}" in text and "path: pip-freeze.txt" in text
