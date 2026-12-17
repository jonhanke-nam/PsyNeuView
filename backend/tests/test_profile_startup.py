"""The start-up profile and its budget check (#842).

``scripts/profile_startup.py check`` fails when a kind of start regresses
clearly. These tests feed it logs shaped like the Mac app's, so the parsing
and the budgets are held in CI; the timing itself is measured on a real Mac.
"""

import importlib.util
import json
import sys
import time
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "profile_startup.py"
spec = importlib.util.spec_from_file_location("profile_startup", SCRIPT)
ps = importlib.util.module_from_spec(spec)
sys.modules["profile_startup"] = ps  # dataclasses look their module up
spec.loader.exec_module(ps)

NEW_ENV_WITH_UPDATE = """\
[2026-12-17 06:41:09.116] [System] Creating virtual environment...
[2026-12-17 06:41:35.495] [Backend] PNV-START pnl-update begin
[2026-12-17 06:41:35.546] [Backend] INFO:     app.services.pnl_updates: pnl_updates: installing the ready update before starting
[2026-12-17 06:42:53.380] [Backend] PNV-START pnl-update end elapsed=77.9 detail=Updated
[2026-12-17 06:42:56.251] [Backend] PNV-START import-psyneulink end elapsed=2.9
[2026-12-17 06:42:56.255] [Backend] PNV-START ready end elapsed=87.7
"""
ORDINARY_WITH_LATER_CHECK = """\
[2026-12-15 01:54:18.967] [Backend] PNV-START pnl-update begin
[2026-12-15 01:54:20.748] [Backend] PNV-START pnl-update end elapsed=1.8 detail=no%20update%20ready
[2026-12-15 01:54:23.449] [Backend] PNV-START ready end elapsed=5.0
[2026-12-15 05:54:23.490] [Backend] INFO: pnl_updates: installing the ready update before starting
"""


def _write_logs(tmp_path, starts):
    lines = []
    for local, text, record in starts:
        stamp = time.mktime(time.strptime(local, "%Y-%m-%d_%H-%M-%S"))
        (tmp_path / f"launch-{local}.log").write_text(text)
        record = {"date": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(stamp + 1)), **record}
        lines.append(json.dumps(record))
    (tmp_path / "startup-times.jsonl").write_text("\n".join(lines) + "\nnot json\n")


def test_each_kind_of_start_is_told_apart(tmp_path):
    _write_logs(tmp_path, [
        ("2026-12-17_06-41-06", NEW_ENV_WITH_UPDATE,
         {"app": "0.6.22-rc3", "steps": {"createEnvironment": 1.7, "installPsyNeuLinkUpdate": 77.9}, "total": 109.5}),
        ("2026-12-15_01-54-18", ORDINARY_WITH_LATER_CHECK,
         {"app": "0.6.21-rc4", "steps": {"loadPsyNeuLink": 2.7}, "total": 5.3}),
    ])
    starts = {s.app: s for s in ps.collect(tmp_path)}
    assert starts["0.6.22-rc3"].kind == "new-environment+pnl-update"
    assert starts["0.6.22-rc3"].phases["pnl-update"] == 77.9
    # A scheduled check hours later in the same log says nothing about the start.
    assert starts["0.6.21-rc4"].kind == "ordinary"
    assert "| new-environment+pnl-update |" in ps.report_table(list(starts.values()))


def test_the_pnl_install_phase_marks_an_update_too():
    kind, _ = ps.classify_launch_log("PNV-START pnl-install begin detail=x\nPNV-START ready end elapsed=9.0\n")
    assert kind == "pnl-update"


def test_the_slow_update_of_12_17_is_over_budget_and_names_the_step(tmp_path):
    _write_logs(tmp_path, [("2026-12-17_06-41-06", NEW_ENV_WITH_UPDATE,
                            {"app": "0.6.22-rc3", "steps": {"installPsyNeuLinkUpdate": 77.9}, "total": 109.5})])
    problems = ps.over_budget(ps.collect(tmp_path))
    assert any("Install the PsyNeuLink update took 77.9 s" in p for p in problems)
    assert ps.main(["check", "--logs", str(tmp_path)]) == 1


def test_only_the_latest_start_of_a_kind_counts(tmp_path):
    _write_logs(tmp_path, [
        ("2026-12-15_01-54-18", ORDINARY_WITH_LATER_CHECK, {"app": "old", "steps": {"loadPsyNeuLink": 30.0}, "total": 33.0}),
        ("2026-12-16_01-54-18", ORDINARY_WITH_LATER_CHECK, {"app": "new", "steps": {"loadPsyNeuLink": 2.7}, "total": 5.3}),
    ])
    assert ps.over_budget(ps.collect(tmp_path)) == []
    assert ps.main(["check", "--logs", str(tmp_path)]) == 0


def test_every_budget_names_a_known_step():
    for budgets in ps.BUDGETS.values():
        assert set(budgets) <= set(ps.STEPS) | {"total"}


def test_no_logs_is_no_starts(tmp_path):
    assert ps.collect(tmp_path) == []
