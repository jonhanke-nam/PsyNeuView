"""The flattened view asks show_graph about the outermost composition (#482).

The flattened view inlines nested compositions out of each composition's
``nodes`` and names them in ``childCompositions`` instead. The backend found
the outermost composition from ``nodes`` alone, so in the flattened view it
took a nested one for it: show_graph's node shapes and edge looks, and the
answers kept for the Like show_graph layout, came from the nested composition,
and the outer composition's own nodes had none. The page's rule (modelStore)
reads ``childCompositions`` too; the backend now does the same.
"""

from pathlib import Path

from app.services.sandbox import run_in_sandbox
from app.services.sandbox_worker import _outermost_composition

NESTED_DEMO = str(Path(__file__).resolve().parents[1] / "demos" / "nested_compositions.py")


def test_the_outermost_composition_is_found_in_the_flattened_view():
    flat = [
        {"varName": "inner_comp", "nodes": [], "childCompositions": []},
        {"varName": "outer_comp", "nodes": [], "childCompositions": ["inner_comp"]},
    ]
    assert _outermost_composition(flat) == "outer_comp"


def test_the_flattened_view_draws_the_outer_compositions_nodes_as_show_graph_does():
    show_graph = {"show_controller": True, "show_learning": False}
    flat = run_in_sandbox("introspect", {"file_path": NESTED_DEMO, "flat": True, "show_graph": show_graph})
    nested = run_in_sandbox("introspect", {"file_path": NESTED_DEMO, "show_graph": show_graph})
    # The outer composition's own nodes have show_graph's shapes in both views.
    assert {"outer_a", "outer_b"} <= set(flat.get("showGraphShapes", {}))
    assert flat.get("showGraphShapes") == nested.get("showGraphShapes")
    assert flat.get("showGraphEdges") == nested.get("showGraphEdges")
    # The answers kept for the Like show_graph layout are for the outer composition.
    asked = {a["composition"] for a in flat.get("showGraph", [])}
    assert "outer_comp" in asked, asked
