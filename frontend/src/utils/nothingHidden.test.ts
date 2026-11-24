/**
 * The "nothing hidden" score and its CI ratchet (#389), on made-up geometry.
 */
import { describe, expect, it } from "vitest";
import { ratchet, resample, scoreGeometry, smoothness, type Measured, type NBox, type NEdge, type P } from "./nothingHidden";

const line = (id: string, s: string, t: string, pts: P[]): NEdge => ({ id, s, t, pts: resample(pts) });
const box = (id: string, x: number, y: number, w = 60, h = 30, frame = false): NBox => ({
  id, x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2, frame,
});

describe("nothing-hidden score (#389)", () => {
  it("counts two lines drawn on one course as lines on lines", () => {
    const s = scoreGeometry({
      nodes: [],
      edges: [line("1", "A", "B", [{ x: 0, y: 0 }, { x: 200, y: 0 }]), line("2", "B", "A", [{ x: 200, y: 2 }, { x: 0, y: 2 }])],
    });
    expect(s.edgeOverlapPairs).toBe(1);
    expect(s.edgeOverlapLen).toBeGreaterThan(190);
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

describe("smoothness (#416)", () => {
  it("finds no wiggles or hooks on a straight line or one smooth bend", () => {
    expect(smoothness(resample([{ x: 0, y: 0 }, { x: 400, y: 0 }]))).toMatchObject({ wiggles: 0, hooks: 0, inflections: 0 });
    const arc = Array.from({ length: 41 }, (_, i) => ({ x: 300 * Math.cos((i * Math.PI) / 80), y: 300 * Math.sin((i * Math.PI) / 80) }));
    expect(smoothness(resample(arc))).toMatchObject({ wiggles: 0, hooks: 0, inflections: 0 });
  });

  it("finds wiggles on a rippled line", () => {
    const ripple = Array.from({ length: 401 }, (_, i) => ({ x: i, y: 4 * Math.sin((i * 2 * Math.PI) / 50) }));
    expect(smoothness(resample(ripple)).wiggles).toBeGreaterThan(0);
  });

  it("finds a hook where a line loops back on itself", () => {
    const loop = [
      { x: 0, y: 0 }, { x: 200, y: 0 },
      ...Array.from({ length: 31 }, (_, i) => ({ x: 200 + 20 * Math.sin((i * Math.PI) / 15), y: 20 - 20 * Math.cos((i * Math.PI) / 15) })),
      { x: 0, y: 40 },
    ];
    expect(smoothness(resample(loop)).hooks).toBe(1);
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

  it("always fails a line through a node or nodes on nodes, even when the baseline has them", () => {
    const bad = { ...base, throughNodePairs: 1, nodeOverlapPairs: 1 };
    expect(ratchet({ k: bad }, { k: bad }).failures).toHaveLength(2);
  });

  it("holds Like show_graph to show_graph's own overlaps", () => {
    const m = { ...base, showGraphOverlapPairs: 2 };
    expect(ratchet({ k: m }, { k: m }).failures[0]).toContain("more than show_graph's own 2");
  });

  it("reports improvements, so the baseline can be lowered", () => {
    const { failures, improvements } = ratchet({ k: { ...base, edgeOverlapPairs: 1, edgeOverlapLen: 100, hooks: 0 } }, { k: base });
    expect(failures).toEqual([]);
    expect(improvements).toHaveLength(3);
  });

  it("fails when a view is missing either side, or draws a different number of lines", () => {
    expect(ratchet({ a: base }, { b: base }).failures).toHaveLength(2);
    expect(ratchet({ k: { ...base, edges: 9 } }, { k: base }).failures).toHaveLength(1);
  });
});
