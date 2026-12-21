/**
 * The "nothing hidden" score and its CI ratchet (#389), on made-up geometry.
 * Wiggles and hooks are curveSmoothness.ts's, tested in curveSmoothness.test.ts.
 */
import { describe, expect, it } from "vitest";
import { addedOverlaps, fitToCanvas, linesBehindFrames, ratchet, resample, scoreGeometry, smoothnessOf, type Measured, type NBox, type NEdge, type P } from "./nothingHidden";

const line = (id: string, s: string, t: string, pts: P[]): NEdge => ({ id, s, t, pts: resample(pts) });
const box = (id: string, x: number, y: number, w = 60, h = 30, frame = false): NBox => ({
  id, x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2, frame,
});

describe("nothing-hidden score (#389)", () => {
  it("scores a model with no nodes (a new, blank model, #704) as nothing hidden", () => {
    const empty = { nodes: [], edges: [] };
    const s = scoreGeometry(empty);
    expect(s.edgeOverlapPairs).toBe(0);
    expect(s.throughNodePairs).toBe(0);
    expect(s.worst).toEqual([]);
    expect(fitToCanvas(empty, empty)).toEqual(empty);
  });

  it("counts two lines drawn on one course as lines on lines", () => {
    const s = scoreGeometry({
      nodes: [],
      edges: [line("1", "A", "B", [{ x: 0, y: 0 }, { x: 200, y: 0 }]), line("2", "B", "A", [{ x: 200, y: 2 }, { x: 0, y: 2 }])],
    });
    expect(s.edgeOverlapPairs).toBe(1);
    expect(s.edgeOverlapLen).toBeGreaterThan(190);
    expect(s.overlapPairs).toEqual(["A→B / B→A"]);
  });

  it("doesn't count lines that only cross, or run well apart", () => {
    const s = scoreGeometry({
      nodes: [],
      edges: [
        line("1", "A", "B", [{ x: 0, y: 0 }, { x: 200, y: 0 }]),
        line("2", "C", "D", [{ x: 100, y: -100 }, { x: 100, y: 100 }]),
        line("3", "E", "F", [{ x: 0, y: 20 }, { x: 200, y: 20 }]),
      ],
    });
    expect(s.edgeOverlapPairs).toBe(0);
  });

  it("counts a line through a node it doesn't connect to, but not through a frame or its own ends", () => {
    const nodes = [box("A", 0, 0), box("B", 300, 0), box("X", 150, 0), box("Frame", 150, 0, 400, 200, true)];
    const s = scoreGeometry({ nodes, edges: [line("1", "A", "B", [{ x: 0, y: 0 }, { x: 300, y: 0 }])] });
    expect(s.throughNodePairs).toBe(1);
    expect(s.worst[0]).toContain("passes through X");
  });

  it("doesn't count a line clipping only the empty corner of a node's box", () => {
    const s = scoreGeometry({ nodes: [box("X", 0, 0)], edges: [line("1", "A", "B", [{ x: 20, y: -40 }, { x: 40, y: 0 }])] });
    expect(s.throughNodePairs).toBe(0);
  });

  it("counts nodes on nodes, but not nodes only touching or inside a frame", () => {
    const s = scoreGeometry({
      nodes: [box("A", 0, 0), box("B", 40, 0), box("C", 300, 0), box("D", 360, 0), box("F", 0, 0, 500, 200, true)],
      edges: [],
    });
    expect(s.nodeOverlapPairs).toBe(1);
  });
});

describe("lines near nodes (#525)", () => {
  // A at the left, B at the right, C between them, its top at y = 85.
  const nodes = [box("A", 0, 100), box("B", 300, 100), box("C", 150, 100, 80, 30)];
  it("counts a line within the gap of a node it doesn't connect, not one that keeps it", () => {
    const grazing = scoreGeometry({ nodes, edges: [line("e", "A", "B", [{ x: 30, y: 82 }, { x: 270, y: 82 }])] });
    expect(grazing.nearNodePairs).toBe(1);
    expect(grazing.throughNodePairs).toBe(0);
    const clear = scoreGeometry({ nodes, edges: [line("e", "A", "B", [{ x: 30, y: 75 }, { x: 270, y: 75 }])] });
    expect(clear.nearNodePairs).toBe(0);
  });

  it("follows the gap, and 0 turns it off", () => {
    const g = { nodes, edges: [line("e", "A", "B", [{ x: 30, y: 75 }, { x: 270, y: 75 }])] };
    expect(scoreGeometry(g, undefined, undefined, 16).nearNodePairs).toBe(1);
    expect(scoreGeometry({ nodes, edges: [line("e", "A", "B", [{ x: 30, y: 84 }, { x: 270, y: 84 }])] }, undefined, undefined, 0).nearNodePairs).toBe(0);
  });

  it("doesn't count a node the line ends on, even under another name (a frame's member)", () => {
    const g = { nodes, edges: [line("e", "FRAME", "B", [{ x: 150, y: 85 }, { x: 270, y: 85 }])] };
    expect(scoreGeometry(g).nearNodePairs).toBe(0);
  });
});

describe("a learned projection's diamond (#572)", () => {
  // With learning shown, a projection that learns is drawn as a diamond of its
  // own (#469), read off the page as a node like any other: a wide, flat one.
  const D: NBox = { ...box("MappingProjection from SAMPLE to Action Selection", 300, 120, 600, 40), shape: "diamond" };
  it("counts a line through the diamond's tip, and one within the gap of it", () => {
    const nodes = [D, box("Action Selection", 450, 300), box("PredictionError", 600, -60)];
    const through = line("1", "Action Selection", "PredictionError", [{ x: 490, y: 285 }, { x: 510, y: -45 }]);
    const s = scoreGeometry({ nodes, edges: [through] });
    expect(s.throughNodePairs).toBe(1);
    expect(s.worst.join(" ")).toContain(`passes through ${D.id}`);
    const beside = line("2", "Action Selection", "PredictionError", [{ x: 604, y: 285 }, { x: 604, y: -45 }]);
    const n = scoreGeometry({ nodes, edges: [beside] });
    expect(n.throughNodePairs).toBe(0);
    expect(n.nearNodePairs).toBe(1);
  });

  it("is measured by its own outline, not its box's oval: a line past its tip, clear of it, counts for nothing", () => {
    // 8 above the diamond's middle row, from x = 480 to 600: inside the oval round its box, outside the diamond.
    const nodes = [D, box("A", 430, 80), box("B", 650, 80)];
    const pts = [{ x: 480, y: 112 }, { x: 600, y: 112 }];
    expect(scoreGeometry({ nodes, edges: [line("1", "A", "B", pts)] }).throughNodePairs).toBe(0);
    // The same line counts against a node drawn as the oval.
    const oval = { ...D, shape: undefined };
    expect(scoreGeometry({ nodes: [oval, nodes[1], nodes[2]], edges: [line("1", "A", "B", pts)] }).throughNodePairs).toBe(1);
  });

  it("doesn't count the two halves of the projection's own line, which end on it", () => {
    const nodes = [D, box("SAMPLE", 300, 300), box("Action Selection", 300, -60)];
    const s = scoreGeometry({
      nodes,
      edges: [
        line("p", "SAMPLE", D.id, [{ x: 300, y: 285 }, { x: 300, y: 140 }]),
        line("p::to-receiver", D.id, "Action Selection", [{ x: 300, y: 100 }, { x: 300, y: -45 }]),
      ],
    });
    expect(s.throughNodePairs).toBe(0);
    expect(s.nearNodePairs).toBe(0);
  });
});

describe("line names in the score (#508)", () => {
  it("counts names on names and names on nodes, but not names merely touching or inside a frame", () => {
    const nodes = [box("A", 0, 0), box("Frame", 0, 100, 600, 400, true)];
    const edges = [line("e1", "A", "B", [{ x: 0, y: 0 }, { x: 0, y: 300 }]), line("e2", "C", "D", [{ x: 40, y: 0 }, { x: 40, y: 300 }])];
    const labels = [
      { id: "e1", x0: -20, y0: 100, x1: 60, y1: 120 },
      { id: "e2", x0: 10, y0: 110, x1: 90, y1: 130 }, // on e1's name
      { id: "x", x0: 60, y0: 100, x1: 100, y1: 120 }, // touches e1's name only
      { id: "y", x0: -10, y0: 5, x1: 50, y1: 25 }, // on node A
    ];
    const s = scoreGeometry({ nodes, edges, labels });
    expect(s.names).toBe(4);
    expect(s.nameNamePairs).toBe(2); // e1/e2, and e2/x
    expect(s.nameNodePairs).toBe(1);
    expect(s.worst[0]).toContain("covers A");
    expect(s.worst.some((w) => w.includes("line names overlap: A→B / C→D"))).toBe(true);
  });
});

describe("smoothness over all lines (#389)", () => {
  it("leaves out self-loops, which turn back by design", () => {
    // In along a straight, round a tight loop, and back out.
    const loop = [
      { x: -100, y: 0 },
      ...Array.from({ length: 41 }, (_, i) => ({ x: 15 * Math.sin((i * 2 * Math.PI) / 40), y: 15 - 15 * Math.cos((i * 2 * Math.PI) / 40) })),
      { x: 100, y: 0 },
    ];
    expect(smoothnessOf([line("1", "A", "A", loop)]).hooks).toBe(0);
    expect(smoothnessOf([line("1", "A", "B", loop)]).hooks).toBeGreaterThan(0);
  });
});

describe("the ratchet (#389)", () => {
  const base: Measured = {
    edges: 10, nodes: 8, throughNodePairs: 0, nodeOverlapPairs: 0, edgeOverlapPairs: 3, edgeOverlapLen: 400, wiggles: 1, hooks: 1,
  };

  it("passes the baseline itself, with no improvements", () => {
    expect(ratchet({ k: base }, { k: base })).toEqual({ failures: [], improvements: [] });
  });

  it("fails when overlaps, wiggles or hooks go up", () => {
    const { failures } = ratchet({ k: { ...base, edgeOverlapPairs: 4, wiggles: 2, hooks: 2 } }, { k: base });
    expect(failures).toHaveLength(3);
  });

  it("allows overlap length to move by a sample or two, not more", () => {
    expect(ratchet({ k: { ...base, edgeOverlapLen: 408 } }, { k: base }).failures).toEqual([]);
    expect(ratchet({ k: { ...base, edgeOverlapLen: 450 } }, { k: base }).failures).toHaveLength(1);
  });

  it("always fails a line within the gap of a node (#525)", () => {
    const bad = { ...base, nearNodePairs: 1 };
    expect(ratchet({ k: bad }, { k: bad }).failures).toHaveLength(1);
  });

  it("always fails a line through a node or nodes on nodes, even when the baseline has them", () => {
    const bad = { ...base, throughNodePairs: 1, nodeOverlapPairs: 1 };
    expect(ratchet({ k: bad }, { k: bad }).failures).toHaveLength(2);
  });

  it("fails Like show_graph on a pair of lines on lines that show_graph's own picture keeps apart", () => {
    const m = { ...base, showGraphAdded: ["A→B / C→D"] };
    expect(ratchet({ k: m }, { k: m }).failures[0]).toContain("show_graph's own picture keeps apart: A→B / C→D");
  });

  it("matches pairs by name, each once", () => {
    expect(addedOverlaps(["A→B / B→A", "A→B / B→A", "C→D / E→F"], ["A→B / B→A"])).toEqual(["A→B / B→A", "C→D / E→F"]);
  });

  it("lets Like show_graph rise as far as show_graph's own overlaps, not beyond", () => {
    const m = { ...base, showGraphOverlapPairs: 5, showGraphOverlapLen: 700 };
    expect(ratchet({ k: { ...m, edgeOverlapPairs: 5, edgeOverlapLen: 700 } }, { k: base }).failures).toEqual([]);
    expect(ratchet({ k: { ...m, edgeOverlapLen: 800 } }, { k: base }).failures).toHaveLength(1);
  });

  it("reports improvements, so the baseline can be lowered", () => {
    const { failures, improvements } = ratchet({ k: { ...base, edgeOverlapPairs: 1, edgeOverlapLen: 100, hooks: 0 } }, { k: base });
    expect(failures).toEqual([]);
    expect(improvements).toHaveLength(3);
  });

  it("holds an unsteady measurement to the absolute rules only", () => {
    const worse = { ...base, edgeOverlapPairs: 9, wiggles: 5 };
    expect(ratchet({ k: worse }, { k: base }, new Set(["k"])).failures).toEqual([]);
    expect(ratchet({ k: { ...worse, throughNodePairs: 1 } }, { k: base }, new Set(["k"])).failures).toHaveLength(1);
  });

  it("always fails a line name on a node, and holds names on names to the baseline (#508)", () => {
    const named = { ...base, names: 12, nameNamePairs: 2, nameNodePairs: 0 };
    expect(ratchet({ k: named }, { k: named }).failures).toEqual([]);
    expect(ratchet({ k: { ...named, nameNodePairs: 1 } }, { k: { ...named, nameNodePairs: 1 } }).failures).toHaveLength(1);
    expect(ratchet({ k: { ...named, nameNamePairs: 3 } }, { k: named }).failures).toHaveLength(1);
    expect(ratchet({ k: { ...named, nameNamePairs: 0 } }, { k: named }).improvements).toHaveLength(1);
    expect(ratchet({ k: { ...named, names: 11 } }, { k: named }).failures).toHaveLength(1);
  });

  it("fails when a view is missing either side, or draws a different number of lines", () => {
    expect(ratchet({ a: base }, { b: base }).failures).toHaveLength(2);
    expect(ratchet({ k: { ...base, edges: 9 } }, { k: base }).failures).toHaveLength(1);
  });
});

describe("show_graph's picture at the canvas's scale (#389)", () => {
  it("maps points onto flow units, flipping an axis where the canvas does", () => {
    const sg = {
      nodes: [box("A", 0, 0), box("B", 100, 200)],
      edges: [{ id: "1", s: "A", t: "B", pts: [{ x: 0, y: 0 }, { x: 100, y: 200 }] }],
    };
    const canvas = { nodes: [box("A", 10, 500), box("B", 160, 100)], edges: [] };
    const e = fitToCanvas(sg, canvas).edges[0].pts;
    expect(e[0]).toMatchObject({ x: expect.closeTo(10, 0), y: expect.closeTo(500, 0) });
    // x scaled by 1.5, y by -2: each axis on its own.
    expect(e[e.length - 1]).toMatchObject({ x: expect.closeTo(160, 0), y: expect.closeTo(100, 0) });
  });

  it("leaves the picture alone when too few nodes match", () => {
    const sg = { nodes: [box("A", 0, 0)], edges: [] };
    expect(fitToCanvas(sg, { nodes: [box("Z", 5, 5)], edges: [] })).toBe(sg);
  });
});

describe("line ends sharing a point (#587)", () => {
  it("counts two ends on one node within the tolerance, not ends apart or on different nodes", () => {
    const nodes = [box("W", 0, 0, 160, 160), box("R", 300, 0), box("T", 300, -100)];
    const s = scoreGeometry({
      nodes,
      edges: [
        // Cohen & Huston's horse race as it was: W→R and T→W a pixel apart on W.
        line("1", "W", "R", [{ x: 80, y: 4 }, { x: 270, y: 0 }]),
        line("2", "T", "W", [{ x: 270, y: -100 }, { x: 80, y: 5 }]),
        // Well apart on W.
        line("3", "R", "W", [{ x: 270, y: 10 }, { x: 78, y: 20 }]),
        // Near the others, but its end is on R.
        line("4", "T", "R", [{ x: 300, y: -85 }, { x: 290, y: -15 }]),
      ],
    });
    expect(s.sharedEndPairs).toBe(1);
    expect(s.worst.join("\n")).toContain("share a point on W");
  });

  it("must be 0, or in Like show_graph no more than show_graph's own", () => {
    const base: Measured = { edges: 2, nodes: 2, throughNodePairs: 0, nodeOverlapPairs: 0, edgeOverlapPairs: 0, edgeOverlapLen: 0, wiggles: 0, hooks: 0 };
    const bad = { ...base, sharedEndPairs: 1 };
    expect(ratchet({ k: bad }, { k: bad }).failures).toHaveLength(1);
    expect(ratchet({ k: { ...bad, showGraphSharedEndPairs: 1 } }, { k: base }).failures).toEqual([]);
    expect(ratchet({ k: { ...bad, sharedEndPairs: 2, showGraphSharedEndPairs: 1 } }, { k: base }).failures).toHaveLength(1);
  });
});

describe("lines behind frames (#967)", () => {
  // A frame from x = 100 to 300 with a member M; A and B outside it.
  const nodes = [box("F", 200, 0, 200, 200, true), box("M", 200, 0), box("A", 0, 0), box("B", 400, 0)];
  it("counts a line across a frame neither end is in", () => {
    const g = { nodes, edges: [line("1", "A", "B", [{ x: 30, y: 0 }, { x: 370, y: 0 }])] };
    expect(linesBehindFrames(g)).toEqual(["A→B behind F"]);
  });

  it("doesn't count a line to a member or to the frame, or one only touching its edge", () => {
    const g = {
      nodes,
      edges: [
        line("1", "A", "M", [{ x: 30, y: 0 }, { x: 170, y: 0 }]),
        line("2", "F", "B", [{ x: 300, y: 0 }, { x: 370, y: 0 }]),
        line("3", "A", "B", [{ x: 30, y: -101 }, { x: 370, y: -101 }]),
      ],
    };
    expect(linesBehindFrames(g)).toEqual([]);
  });
});
