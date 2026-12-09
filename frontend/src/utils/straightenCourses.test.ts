import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { nearlyStraight, offChord, straightenCourses, straightTolerance, type StraightenIn } from "./straightenCourses";
import type { SolidBox } from "./separateCourses";
import { applyShowGraphPlacementWithCurves, cutToOutlines, graphSignature, placementFromGraphviz } from "./showGraphLayout";
import { controlPointsOf } from "./routeScore";
import { piecesPath } from "./showGraphLayout";

// #694: a nearly straight show_graph course between two nodes it points
// straight at is drawn as the straight line through their centres.
type P = { x: number; y: number };
type Cubic = [P, P, P, P];
const line = (a: P, b: P): Cubic => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 }, b];
const box = (id: string, cx: number, cy: number, w = 120, h = 46): SolidBox => ({ id, x: cx - w / 2, y: cy - h / 2, w, h });
const centre = (b: SolidBox): P => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

function straightOf(boxes: SolidBox[]) {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  return (s: string, t: string) => cutToOutlines([line(centre(byId.get(s)!), centre(byId.get(t)!))], byId.get(s)!, byId.get(t)!);
}

describe("straightening show_graph's near-straight courses (#694)", () => {
  // input_node under output_node; show_graph's line 13 units left of both
  // centres, bowing a unit or two (the new model's course, on the canvas).
  const A = box("A", 100, 200);
  const B = box("B", 100, 60);
  const wobbly: StraightenIn = {
    id: "ab", s: "A", t: "B",
    pieces: [
      [{ x: 87, y: 178 }, { x: 85.5, y: 150 }, { x: 85, y: 120 }, { x: 85.5, y: 100 }],
      [{ x: 85.5, y: 100 }, { x: 86, y: 95 }, { x: 86.5, y: 90 }, { x: 87, y: 82 }],
    ],
  };

  it("counts a course as straight when its control points lie within the tolerance of its chord", () => {
    expect(nearlyStraight(wobbly.pieces)).toBe(true);
    const bent: Cubic[] = [[{ x: 0, y: 0 }, { x: 30, y: 30 }, { x: 30, y: 70 }, { x: 0, y: 100 }]];
    expect(nearlyStraight(bent)).toBe(false);
    expect(straightTolerance(20)).toBe(2);
    expect(straightTolerance(1000)).toBe(6);
  });

  it("draws it as the straight line through both centres, with fewer control points", () => {
    const moved = straightenCourses([wobbly], [A, B], 10, straightOf([A, B]));
    const got = moved.get("ab")!;
    expect(got).toBeDefined();
    expect(got).toHaveLength(1);
    const [a, b] = [got[0][0], got[0][3]];
    expect(offChord(got.flat(), a, b)).toBeLessThan(0.01);
    expect(offChord([centre(A), centre(B)], a, b)).toBeLessThan(0.01);
    // From A's outline to B's: A's top edge, B's bottom edge.
    expect(a.y).toBeCloseTo(A.y, 3);
    expect(b.y).toBeCloseTo(B.y + B.h, 3);
    expect(controlPointsOf(piecesPath(got))).toBeLessThan(controlPointsOf(piecesPath(wobbly.pieces)));
  });

  it("keeps a course that really bends", () => {
    const bent: StraightenIn = { id: "ab", s: "A", t: "B", pieces: [[{ x: 100, y: 177 }, { x: 160, y: 150 }, { x: 160, y: 110 }, { x: 100, y: 83 }]] };
    expect(straightenCourses([bent], [A, B], 10, straightOf([A, B])).size).toBe(0);
  });

  it("keeps a straight course that points elsewhere than the centre line", () => {
    const C = box("C", 300, 60);
    // Nearly straight, but from A towards B, while the line it joins is A to C.
    const skew: StraightenIn = { id: "ac", s: "A", t: "C", pieces: [line({ x: 100, y: 177 }, { x: 100, y: 83 })] };
    expect(straightenCourses([skew], [A, B, C], 10, straightOf([A, B, C])).size).toBe(0);
  });

  it("keeps two lines between the same pair in their own lanes", () => {
    const back: StraightenIn = { id: "ba", s: "B", t: "A", pieces: [line({ x: 113, y: 82 }, { x: 113, y: 178 })] };
    expect(straightenCourses([wobbly, back], [A, B], 10, straightOf([A, B])).size).toBe(0);
  });

  it("keeps the course when the straight line would come within the gap of another node", () => {
    // A small node sits on the centre line, clear of show_graph's course.
    const M = box("M", 104, 130, 12, 12);
    expect(straightenCourses([wobbly], [A, B, M], 10, straightOf([A, B, M])).size).toBe(0);
  });

  it("keeps the course when the straight line would run on another line", () => {
    const other: StraightenIn = { id: "x", s: "C", t: "D", pieces: [line({ x: 100, y: 170 }, { x: 100, y: 90 })] };
    expect(straightenCourses([wobbly, other], [A, B], 10, straightOf([A, B])).has("ab")).toBe(false);
  });

  it("leaves a course that is already the straight centre line alone", () => {
    const already = straightOf([A, B])("A", "B")!;
    expect(straightenCourses([{ id: "ab", s: "A", t: "B", pieces: already }], [A, B], 10, straightOf([A, B])).size).toBe(0);
  });
});

// A new model's show_graph description, as the backend returns it: show_graph
// adds two invisible edges between the pair, and Graphviz gives the drawn line
// its own lane beside them, left of both centres.
const NEW_MODEL_DOT = `digraph straight_line_694 {
	graph [label=straight_line_694 overlap=False rankdir=BT]
	node [color=black fontname=arial fontsize=12 penwidth=1 shape=record]
	edge [fontname=arial fontsize=10]
	input_node [color=green penwidth=3 rank=source shape=oval]
	input_node -> output_node [label="" arrowhead=normal color=black penwidth=1]
	output_node [color=red penwidth=3 rank=max shape=oval]
	{ rank=source input_node }
	{ rank=sink output_node }
	input_node -> output_node [arrowhead=none constraint=true style=invis weight=100]
	input_node -> output_node [arrowhead=none constraint=true style=invis weight=100]
}`;

describe("a new model's line, Like show_graph (#694)", () => {
  const mech = (id: string, w: number, h: number): Node => ({
    id, type: "mechanismNode", position: { x: 0, y: 0 }, data: { label: id }, measured: { width: w, height: h },
  });
  const nodes = [mech("input_node", 121, 45), mech("output_node", 136, 46)];
  const edges: Edge[] = [{ id: "p", source: "input_node", target: "output_node" }];

  it("show_graph's own course is left of both centres (the cause)", async () => {
    const gv = await Graphviz.load();
    const placement = placementFromGraphviz(JSON.parse(gv.layout(NEW_MODEL_DOT, "json", "dot")), graphSignature(nodes));
    const [drawn] = placement.edges;
    const centreX = placement.nodes.get("input_node")!.x;
    expect(placement.nodes.get("output_node")!.x).toBeCloseTo(centreX, 3);
    expect(Math.min(...drawn.spline.map((p) => Math.abs(p.x - centreX)))).toBeGreaterThan(5);
  });

  it("is drawn straight, centre to centre", async () => {
    const gv = await Graphviz.load();
    const placement = placementFromGraphviz(JSON.parse(gv.layout(NEW_MODEL_DOT, "json", "dot")), graphSignature(nodes));
    const { nodes: laid, curves } = applyShowGraphPlacementWithCurves(nodes, edges, placement)!;
    const c = curves.p;
    expect(c.straightened).toBe(true);
    const at = (id: string, w: number, h: number) => {
      const n = laid.find((x) => x.id === id)!;
      return { x: n.position.x + w / 2, y: n.position.y + h / 2 };
    };
    const [s, t] = [at("input_node", 121, 45), at("output_node", 136, 46)];
    const [a, b] = [c.pieces[0][0], c.pieces[c.pieces.length - 1][3]];
    expect(offChord(c.pieces.flat(), a, b)).toBeLessThan(1);
    expect(offChord([s, t], a, b)).toBeLessThan(1);
    expect(controlPointsOf(piecesPath(c.pieces))).toBe(0);
  });
});
