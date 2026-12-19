"""The status bar's counts (#605).

Each composition's counts include what is nested inside it; the whole file's
totals add up only its outermost compositions, so a nested composition is not
counted twice (the flattened view used to read 6 mechanisms for a file with
4). Only outermost compositions are "top-level" (B12): a file whose one
composition nests another has no "2 top-level compositions" warning.
"""

from pathlib import Path

from app.services.introspector import load_and_introspect
from app.services.sandbox_worker import composition_counts

FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "e2e" / "fixtures"

INNER = {"varName": "inner", "name": "inner",
         "nodes": [{"kind": "mechanism", "varName": "a"}, {"kind": "mechanism", "varName": "b"}],
         "projections": [{}]}


def test_nested_view_counts_the_nested_composition_once():
    outer = {"varName": "outer", "name": "outer", "childCompositions": ["inner"],
             "nodes": [{"kind": "mechanism", "varName": "x"},
                       {"kind": "composition", "varName": "inner", "nodes": INNER["nodes"]},
                       {"kind": "mechanism", "varName": "y"}],
             "projections": [{}, {}]}
    counts, top = composition_counts([INNER, outer])
    assert top == ["outer"]
    assert counts["outer"] == {"mechanismCount": 4, "projectionCount": 3, "nestedCompositionCount": 1}
    assert counts["inner"] == {"mechanismCount": 2, "projectionCount": 1, "nestedCompositionCount": 0}


def test_flattened_view_counts_the_same():
    outer = {"varName": "outer", "name": "outer", "childCompositions": ["inner"],
             "nodes": [{"kind": "mechanism"} for _ in range(4)], "projections": [{}, {}, {}]}
    counts, top = composition_counts([INNER, outer])
    assert top == ["outer"]
    assert counts["outer"] == {"mechanismCount": 4, "projectionCount": 3, "nestedCompositionCount": 1}


def test_two_separate_compositions_are_both_top_level():
    other = {"varName": "other", "name": "other", "nodes": [{"kind": "mechanism"}], "projections": []}
    _, top = composition_counts([INNER, other])
    assert top == ["inner", "other"]


def test_a_nested_file_has_no_top_level_warning_and_honest_totals():
    for flat in (False, True):
        d = load_and_introspect(str(FIXTURES / "nested_minimal.py"), flat=flat)["diagnostics"]
        assert not any("top-level compositions" in w for w in d["warnings"]), flat
        assert (d["mechanismCount"], d["projectionCount"], d["compositionCount"]) == (4, 3, 2), flat
        assert d["compositionCounts"]["nested_minimal"]["nestedCompositionCount"] == 1
