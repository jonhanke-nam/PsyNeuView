#!/usr/bin/env python3
"""Profile PsyNeuView's start-up, step by step, and hold it to a budget (#842).

Three commands. None of them starts, stops or changes the app, and none
writes outside the folder you name.

``report``
    A table of every recorded start, from the Mac app's logs
    (``~/Library/Logs/PsyNeuView``: ``startup-times.jsonl`` for the steps,
    ``launch-*.log`` for what kind of start it was and the backend's
    ``PNV-START`` phase lines). Each start is one of three kinds:

    - ``new-environment``: the first start after an app update, which builds
      a new Python environment;
    - ``pnl-update``: a start that installed a PsyNeuLink update;
    - ``ordinary``: neither.

    A start can be both of the first two; it is then reported as
    ``new-environment+pnl-update``.

``check``
    The same starts against the budgets below: exits 1, naming the step, when
    the most recent start of a kind took longer than its budget for a step.
    Run it after a release's first start on a real Mac; CI has no Mac with
    the security software that made the first start slow, so it tests the
    parsing and the budgets, not the machine.

``first-import --venv DIR --workdir DIR``
    Reproduces the slow first ``import psyneulink`` of a new environment.
    Copies the environment (an APFS clone, which is what uv makes: same bytes,
    new files) and PsyNeuLink's editable checkout into ``--workdir``, then
    times the first and the second import in the copy, with
    ``python -X importtime``, and splits the first into native libraries
    against Python modules. With ``--link-from DIR`` (another copy made here,
    never the app's own environment), each native library is first replaced by
    a hard link to that copy's, which is what the Mac app now does
    (PsyNeuView-MacApp, ``EnvironmentReuse``). The source environment is only
    read.

Run with any Python 3.10+; ``first-import`` runs the copied environment's own.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

LOG_DIR = Path.home() / "Library" / "Logs" / "PsyNeuView"

# The Mac app's step ids (startup-times.jsonl), in the order a start runs them,
# with the names the starting window shows.
STEPS = {
    "getPsyNeuView": "Unpack PsyNeuView",
    "python": "Set up Python",
    "createEnvironment": "Create the environment",
    "installPackages": "Install packages",
    "prepareFastStart": "Prepare for a fast first start",
    "startServer": "Start the server",
    "installPsyNeuLinkUpdate": "Install the PsyNeuLink update",
    "loadPsyNeuLink": "Load PsyNeuLink",
    "warmModelRunner": "Warm up the model runner",
}

# Seconds. Generous on purpose: a check that cries wolf gets ignored. Each is
# about twice what the step takes after #842 on the owner's Mac, and well
# under what it took before, so a return of the old cost fails clearly.
BUDGETS: dict[str, dict[str, float]] = {
    "ordinary": {"startServer": 2.0, "installPsyNeuLinkUpdate": 3.0, "loadPsyNeuLink": 6.0, "total": 10.0},
    "pnl-update": {"startServer": 2.0, "installPsyNeuLinkUpdate": 20.0, "loadPsyNeuLink": 8.0, "total": 30.0},
    "new-environment": {
        "python": 4.0, "createEnvironment": 4.0, "installPackages": 15.0, "prepareFastStart": 10.0,
        "startServer": 5.0, "installPsyNeuLinkUpdate": 8.0, "loadPsyNeuLink": 20.0, "total": 60.0,
    },
    "new-environment+pnl-update": {
        "python": 4.0, "createEnvironment": 4.0, "installPackages": 15.0, "prepareFastStart": 10.0,
        "startServer": 5.0, "installPsyNeuLinkUpdate": 25.0, "loadPsyNeuLink": 8.0, "total": 70.0,
    },
}

_LAUNCH_NAME = re.compile(r"launch-(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})\.log$")
_PHASE = re.compile(r"PNV-START (\S+) (begin|end|skip)(?: elapsed=([\d.]+))?")


@dataclass
class Start:
    """One start: when, which app, what kind, and each step's seconds."""

    at: float
    app: str = ""
    kind: str = "ordinary"
    steps: dict[str, float] = field(default_factory=dict)
    total: float | None = None
    phases: dict[str, float] = field(default_factory=dict)
    launch_log: str | None = None


def read_startup_times(path: Path) -> list[Start]:
    """The Mac app's own record, one JSON object per line. Bad lines are skipped."""
    starts = []
    if not path.exists():
        return starts
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        try:
            rec = json.loads(line)
            at = datetime.fromisoformat(rec["date"].replace("Z", "+00:00")).timestamp()
        except (ValueError, KeyError, TypeError, AttributeError):
            continue
        steps = {k: float(v) for k, v in (rec.get("steps") or {}).items() if isinstance(v, (int, float))}
        starts.append(Start(at=at, app=str(rec.get("app", "")), steps=steps, total=rec.get("total")))
    return starts


def classify_launch_log(text: str) -> tuple[str, dict[str, float]]:
    """What kind of start a launch log records, and its backend phase times.

    Only the start itself is read: the log goes on for the whole session,
    and the scheduled checks later in it say nothing about the start.
    """
    end = text.find("PNV-START ready end")
    head = text if end < 0 else text[: text.find("\n", end) + 1 or len(text)]
    new_env = "Creating virtual environment" in head
    update = ("PNV-START pnl-install begin" in head
              or "pnl_updates: installing the ready update before starting" in head)
    kind = "+".join(k for k, on in (("new-environment", new_env), ("pnl-update", update)) if on) or "ordinary"
    phases = {}
    for m in _PHASE.finditer(head):
        if m.group(2) == "end" and m.group(3):
            phases[m.group(1)] = float(m.group(3))
    return kind, phases


def launch_logs(log_dir: Path) -> list[tuple[float, Path]]:
    out = []
    for p in sorted(log_dir.glob("launch-*.log")):
        m = _LAUNCH_NAME.search(p.name)
        if not m:
            continue
        # The name is the Mac's local time.
        out.append((time.mktime(time.strptime(m.group(1), "%Y-%m-%d_%H-%M-%S")), p))
    return out


def collect(log_dir: Path = LOG_DIR) -> list[Start]:
    """Every recorded start, each matched to its launch log (the nearest
    within two minutes of the app's own record)."""
    starts = read_startup_times(log_dir / "startup-times.jsonl")
    logs = launch_logs(log_dir)
    for s in starts:
        near = [(abs(at - s.at), p) for at, p in logs if abs(at - s.at) < 120]
        if near:
            path = min(near)[1]
            s.kind, s.phases = classify_launch_log(path.read_text(encoding="utf-8", errors="replace"))
            s.launch_log = path.name
        elif "createEnvironment" in s.steps:
            s.kind = "new-environment"
    return starts


def report_table(starts: list[Start]) -> str:
    cols = [k for k in STEPS if any(k in s.steps for s in starts)]
    head = ["When", "App", "Kind"] + [STEPS[c] for c in cols] + ["Total"]
    rows = []
    for s in starts:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(s.at))
        cells = [f"{s.steps[c]:.1f}" if c in s.steps else "–" for c in cols]
        total = f"{s.total:.1f}" if isinstance(s.total, (int, float)) else "–"
        rows.append([when, s.app, s.kind] + cells + [total])
    lines = ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
    lines += ["| " + " | ".join(r) + " |" for r in rows]
    return "\n".join(lines)


def over_budget(starts: list[Start], budgets: dict[str, dict[str, float]] = BUDGETS) -> list[str]:
    """For the most recent start of each kind: every step over its budget, in plain words."""
    latest: dict[str, Start] = {}
    for s in starts:
        if s.kind not in latest or s.at > latest[s.kind].at:
            latest[s.kind] = s
    problems = []
    for kind, s in sorted(latest.items()):
        for step, limit in budgets.get(kind, {}).items():
            took = s.total if step == "total" else s.steps.get(step)
            if isinstance(took, (int, float)) and took > limit:
                name = "the whole start" if step == "total" else STEPS.get(step, step)
                when = time.strftime("%Y-%m-%d %H:%M", time.localtime(s.at))
                problems.append(f"{kind} start at {when} (app {s.app}): {name} took {took:.1f} s, budget {limit:.1f} s")
    return problems


# ── first-import: the experiment ─────────────────────────────────────────


def _editable_finder(site: Path) -> Path | None:
    found = sorted(site.glob("__editable___psyneulink_*_finder.py"))
    return found[0] if found else None


def _site_packages(venv: Path) -> Path:
    found = sorted(venv.glob("lib/python3.*/site-packages"))
    if not found:
        raise SystemExit(f"no site-packages under {venv}")
    return found[0]


def copy_environment(venv: Path, workdir: Path, name: str) -> Path:
    """An APFS clone of ``venv`` (and of an editable PsyNeuLink's package
    folder) under ``workdir``, with times kept so the bytecode stays valid."""
    dest = workdir / name
    if dest.exists():
        raise SystemExit(f"{dest} exists; pick another --workdir or remove it")
    subprocess.run(["cp", "-Rcp", str(venv), str(dest)], check=True)
    finder = _editable_finder(_site_packages(dest))
    if finder:
        text = finder.read_text()
        m = re.search(r"MAPPING[^=]*=\s*\{'psyneulink':\s*'([^']+)'", text)
        if m:
            pnl_copy = workdir / f"{name}-psyneulink"
            subprocess.run(["cp", "-Rcp", m.group(1), str(pnl_copy)], check=True)
            finder.write_text(text.replace(m.group(1), str(pnl_copy)))
    return dest


def link_native_libraries(site: Path, donor_site: Path) -> int:
    """Replace each native library with a hard link to the donor's identical one."""
    linked = 0
    for path in site.rglob("*"):
        if path.suffix not in (".so", ".dylib") or path.is_symlink() or not path.is_file():
            continue
        other = donor_site / path.relative_to(site)
        try:
            if other.stat().st_size != path.stat().st_size or other.stat().st_ino == path.stat().st_ino:
                continue
            if other.read_bytes() != path.read_bytes():
                continue
            tmp = path.with_name(path.name + ".pnv-link")
            os.link(other, tmp)
            os.replace(tmp, path)
            linked += 1
        except OSError:
            continue
    return linked


def timed_import(python: Path, importtime: Path | None = None) -> tuple[float, float]:
    """Wall and CPU seconds of a fresh ``import psyneulink``."""
    args = [str(python)] + (["-X", "importtime"] if importtime else []) + ["-c", "import psyneulink"]
    before = os.times()
    started = time.monotonic()
    proc = subprocess.run(args, capture_output=True, text=True, timeout=900)
    wall = time.monotonic() - started
    after = os.times()
    if proc.returncode != 0:
        raise SystemExit(f"import psyneulink failed:\n{proc.stderr[-2000:]}")
    if importtime:
        importtime.write_text(proc.stderr)
    cpu = (after.children_user - before.children_user) + (after.children_system - before.children_system)
    return wall, cpu


def split_importtime(importtime_text: str, python: Path) -> dict[str, float]:
    """Self time of native extension modules against Python modules, in seconds."""
    selfs = {}
    for line in importtime_text.splitlines():
        if not line.startswith("import time:") or "self [us]" in line:
            continue
        parts = line[len("import time:"):].split("|")
        selfs[parts[2].strip()] = int(parts[0]) / 1e6
    code = ("import psyneulink, sys, json; print(json.dumps({n: (getattr(m, '__file__', None) or '') "
            "for n, m in list(sys.modules.items())}))")
    files = json.loads(subprocess.run([str(python), "-c", code], capture_output=True, text=True, check=True).stdout)
    native = sum(t for n, t in selfs.items() if files.get(n, "").endswith((".so", ".dylib")))
    slowest = sorted(selfs.items(), key=lambda kv: -kv[1])[:5]
    return {"native": native, "python": sum(selfs.values()) - native, "slowest": slowest}


def first_import(venv: Path, workdir: Path, link_from: Path | None) -> dict:
    workdir.mkdir(parents=True, exist_ok=True)
    name = f"env-{int(time.time())}"
    copy = copy_environment(venv, workdir, name)
    result: dict = {"copy": str(copy)}
    if link_from:
        started = time.monotonic()
        result["linked"] = link_native_libraries(_site_packages(copy), _site_packages(link_from))
        result["link_seconds"] = round(time.monotonic() - started, 2)
    python = copy / "bin" / "python"
    trace = workdir / f"{name}-importtime.txt"
    result["first_wall"], result["first_cpu"] = timed_import(python, trace)
    result["second_wall"], result["second_cpu"] = timed_import(python)
    result["split"] = split_importtime(trace.read_text(), python)
    return result


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    for cmd in ("report", "check"):
        p = sub.add_parser(cmd)
        p.add_argument("--logs", type=Path, default=LOG_DIR, help="the Mac app's log folder")
    p = sub.add_parser("first-import")
    p.add_argument("--venv", type=Path, required=True, help="the environment to copy (only read)")
    p.add_argument("--workdir", type=Path, required=True, help="where the copies go")
    p.add_argument("--link-from", type=Path, help="a copy made here earlier, to hard-link native libraries from")
    args = ap.parse_args(argv)

    if args.command == "report":
        print(report_table(collect(args.logs)))
        return 0
    if args.command == "check":
        problems = over_budget(collect(args.logs))
        for line in problems:
            print("over budget:", line)
        if not problems:
            print("every kind of start is within its budget")
        return 1 if problems else 0
    if args.link_from and args.link_from.resolve() == args.venv.resolve():
        raise SystemExit("--link-from must be a copy made under --workdir, not the source environment")
    r = first_import(args.venv, args.workdir, args.link_from)
    split = r.pop("split")
    print(json.dumps(r, indent=2))
    print(f"first import: native libraries {split['native']:.1f} s, Python modules {split['python']:.1f} s")
    for mod, secs in split["slowest"]:
        print(f"  {secs:6.2f} s  {mod}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
