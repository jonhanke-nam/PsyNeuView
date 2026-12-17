"""The fixed list of what an automatic report may hold (#796)."""

import json

import pytest

from app.services.auto_reports import build, fields
from app.services.auto_reports.published import Published

#: A copy of the list, on purpose. If this test fails because you added a fact:
#: is it something a person agreed to? Then change the list, this copy and
#: LIST_VERSION together, and say so in the pull request.
THE_LIST = """
report.list_version report.install_id report.day
versions.psyneuview versions.psyneulink versions.psyneulink_from versions.python versions.runs_in
computer.system computer.system_version computer.mac_model computer.processor computer.processor_cores
computer.memory_gb
memory.points[].minute memory.points[].models_opened memory.points[].server_mb memory.points[].runner_mb
memory.points[].runner_number memory.points[].server_processor_seconds memory.points[].runner_processor_seconds
times.session_minutes times.start_seconds
times.runs[].finished times.runs[].failed times.runs[].stopped times.runs[].middle_seconds
times.runs[].longest_seconds
times.learning[].finished times.learning[].failed times.learning[].stopped times.learning[].middle_seconds
times.learning[].longest_seconds
crashes.list[].minute crashes.list[].kind crashes.list[].doing
errors.list[].minute errors.list[].times errors.list[].doing errors.list[].raised_in errors.list[].type
errors.list[].wording errors.list[].trace[].file errors.list[].trace[].line errors.list[].trace[].function
use.models_saved use.edits use.steps use.menus use.buttons use.settings_changed use.walkthroughs_started
use.error_messages use.tabs[].tab use.tabs[].times
""".split()


def _types(facts):
    for f in facts:
        if isinstance(f.type, fields.Rows):
            yield from _types(f.type.facts)
        else:
            yield f


ALL = [f for g in fields.FIELDS for f in _types(g.facts)]


def test_the_list_is_exactly_this():
    assert fields.names() == THE_LIST
    assert fields.LIST_VERSION == 1


def test_no_fact_is_free_text():
    """Each type refuses a sentence, a name, a path and a piece of code."""
    for f in ALL:
        assert type(f.type) in (fields.Number, fields.OneOf, fields.Shape, fields.FromSource), f.name
        for text in ("Ada Lovelace", "ada@example.org", "/Users/ada/grant.py", "x = pnl.ProcessingMechanism()",
                     "secret", "1.2.3 secret", "2026-12-16\nsecret", "1.2.3+secret", "Ada16,5", "", {}, ["secret"]):
            assert f.type.keep(text) is None, (f.name, text)


def test_numbers_have_limits():
    n = fields.Number(0, 10)
    assert [n.keep(v) for v in (3, 0, 10, 2.9, 11, -1, True, float("nan"), float("inf"), "3")] == \
        [3, 0, 10, 2, None, None, None, None, None, None]


def test_what_is_not_on_the_list_is_dropped_and_never_named_by_value():
    kept, problems = fields.keep({
        "report": {"day": "2026-12-16", "user": "ada-secret", "list_version": "ada-secret"},
        "crashes": {"list": [{"kind": "SIGSEGV", "model": "ada-secret.py"}, "ada-secret"]},
        "ada": {"anything": "ada-secret"},
    })
    assert kept == {"report": {"day": "2026-12-16"}, "crashes": {"list": [{"kind": "SIGSEGV"}]}}
    assert "ada-secret" not in json.dumps([kept, problems])
    assert "report.user is not on the list" in problems


def test_only_words_from_published_source_pass_as_such():
    fact = fields.FromSource(5)
    assert fact.keep("plain") is None
    assert fact.keep(Published("longer than five")) == "longe"


def test_rows_are_limited():
    rows = next(f for g in fields.FIELDS if g.name == "crashes" for f in g.facts).type
    assert len(rows.keep([{"kind": "SIGBUS"}] * 500)) == rows.most


def test_a_normal_report_fits_the_list(caplog):
    caplog.set_level("WARNING", logger="app.services.auto_reports.build")
    import logging
    app = logging.getLogger("app")
    before, app.propagate = app.propagate, True
    try:
        report = build.report()
    finally:
        app.propagate = before
    assert [r.getMessage() for r in caplog.records if "Left out of the report" in r.getMessage()] == []
    assert list(report) == [g.name for g in fields.FIELDS]
    assert report["versions"]["psyneulink"]


def test_the_page_gets_the_whole_list_in_plain_words():
    shown = fields.described()
    assert [g["name"] for g in shown["groups"]] == [g.name for g in fields.FIELDS]
    assert all(g["says"] and g["title"] and all(f["label"] for f in g["facts"]) for g in shown["groups"])
    assert len(shown["never"]) >= 5


@pytest.mark.parametrize("version,kept", [
    ("0.21.1.0", "0.21.1.0"), ("0.6.22-rc4", "0.6.22-rc4"), ("0.6.22rc1", "0.6.22rc1"),
    ("0.21.1.0+12.gabc.adas-branch", "0.21.1.0"), ("adas-version", None), (None, None),
])
def test_a_versions_own_label_is_left_out(version, kept):
    assert build._version(version) == kept
