/**
 * Keeping lines' ends on a node apart (#587; design principle 3, #388/#403).
 */
import { describe, expect, it } from "vitest";
import { END_MIN_GAP_PX, naturalEnds, outlineArc, settle, spreadEnds, type NodeEnd, type P } from "./endAttach";
import type { Oval } from "./edgeLanes";

const circle: Oval = { cx: 0, cy: 0, a: 80, b: 80 };
const end = (key: string, at: P, heading: P, other?: string): NodeEnd => ({ key, at, heading: () => heading, other });
const onCircle = (y: number): P => ({ x: Math.sqrt(80 * 80 - y * y), y });
const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

describe("settle", () => {
  it("leaves positions with room alone", () => {
    expect(settle([0, 20, 40], 10)).toEqual([0, 20, 40]);
  });
  it("moves crowded positions apart by the gap, each as little as it can", () => {
    const out = settle([0, 1, 30], 10);
    expect(out[1] - out[0]).toBeCloseTo(10);
    expect(out[0] + out[1]).toBeCloseTo(1); // about where the two were
    expect(out[2]).toBe(30);
  });
});

describe("spreadEnds", () => {
  it("moves nothing when the ends are already apart", () => {
    const ends = [end("a|s", onCircle(-30), { x: 300, y: -200 }), end("b|s", onCircle(30), { x: 300, y: 200 })];
    expect(spreadEnds(circle, ends).size).toBe(0);
  });

  it("parts the horse race's four ends on WORDS HIDDEN, the lines to TASK on the side they head off", () => {
    // Two pairs a pixel apart: WORDS HIDDEN↔RESPONSE heading right, and
    // WORDS HIDDEN↔TASK heading up over RESPONSE (the router's first bend).
    const ends = [
      end("RW|t", onCircle(-14), { x: 220, y: -20 }, "R"),
      end("WT|s", onCircle(-13), { x: 120, y: -112 }, "T"),
      end("WR|s", onCircle(4), { x: 220, y: -10 }, "R"),
      end("TW|t", onCircle(5), { x: 120, y: -104 }, "T"),
    ];
    const moved = spreadEnds(circle, ends);
    const at = (k: string) => moved.get(k) ?? ends.find((e) => e.key === k)!.at;
    const keys = ends.map((e) => e.key);
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      expect(dist(at(keys[i]), at(keys[j]))).toBeGreaterThanOrEqual(END_MIN_GAP_PX - 0.5);
    }
    // Top to bottom: the two lines to TASK (outer lane first), then the two to RESPONSE.
    const byY = [...keys].sort((p, q) => at(p).y - at(q).y);
    expect(byY.slice(0, 2).sort()).toEqual(["TW|t", "WT|s"]);
    expect(byY[0]).toBe("WT|s");
    // #388: the pair to RESPONSE keeps its sides.
    expect(at("RW|t").y).toBeLessThan(at("WR|s").y);
  });

  it("spreads by distance along the outline, so ends near a flat oval's tip part too", () => {
    const flat: Oval = { cx: 0, cy: 0, a: 150, b: 12 };
    const tip = { x: 149.9, y: 0.6 };
    const ends = [end("a|s", tip, { x: 400, y: -50 }), end("b|s", { x: 149.8, y: -0.8 }, { x: 400, y: -150 })];
    const moved = spreadEnds(flat, ends);
    const arc = outlineArc(flat);
    let along = Math.abs(arc.at(moved.get("a|s")!) - arc.at(moved.get("b|s")!));
    along = Math.min(along, arc.perimeter - along);
    expect(along).toBeGreaterThanOrEqual(END_MIN_GAP_PX - 0.5);
    // By angle the two would have stayed within a unit of each other.
    expect(dist(moved.get("a|s")!, moved.get("b|s")!)).toBeGreaterThan(4);
  });

  it("keeps a group straddling the left-hand seam together", () => {
    const left = (y: number): P => ({ x: -Math.sqrt(80 * 80 - y * y), y });
    const ends = [end("a|t", left(-1), { x: -300, y: -50 }), end("b|t", left(1), { x: -300, y: 50 })];
    const moved = spreadEnds(circle, ends);
    expect(moved.get("a|t")!.y).toBeLessThan(moved.get("b|t")!.y);
    expect(dist(moved.get("a|t")!, moved.get("b|t")!)).toBeGreaterThanOrEqual(END_MIN_GAP_PX - 0.5);
  });
});

describe("outlineArc", () => {
  it("measures a circle's perimeter and maps positions both ways", () => {
    const arc = outlineArc(circle);
    expect(arc.perimeter).toBeCloseTo(2 * Math.PI * 80, 0);
    const p = arc.point(100);
    expect(arc.at(p)).toBeCloseTo(100, 0);
  });
});

describe("naturalEnds", () => {
  const node = (x: number, y: number, w = 100, h = 100) => ({ position: { x, y }, measured: { width: w, height: h } });
  const lookup = new Map<string, unknown>([["A", node(0, 0)], ["B", node(400, 0)]]);
  const settings = { bundleEdges: true, edgeLaneGap: 16, edgeAttach: {}, portOverrides: {} };

  it("faces the other node", () => {
    const n = naturalEnds({ id: "e", source: "A", target: "B" }, [{ id: "e", source: "A", target: "B" }], lookup, settings)!;
    expect(n.s.x).toBeCloseTo(100);
    expect(n.t.x).toBeCloseTo(400);
    expect(n.sManual || n.tManual).toBe(false);
  });

  it("puts a pair of lines between the same two nodes on their own sides (#388)", () => {
    const e1 = { id: "1", source: "A", target: "B", data: { pairBundleIndex: 0, pairBundleSize: 2, pairBundleSign: 1 } };
    const e2 = { id: "2", source: "B", target: "A", data: { pairBundleIndex: 1, pairBundleSize: 2, pairBundleSign: -1 } };
    const a = naturalEnds(e1, [e1, e2], lookup, settings)!, b = naturalEnds(e2, [e1, e2], lookup, settings)!;
    expect(Math.abs(a.s.y - b.t.y)).toBeGreaterThan(10);
  });

  it("marks a hand-placed end", () => {
    const n = naturalEnds({ id: "e", source: "A", target: "B" }, [], lookup, { ...settings, edgeAttach: { e: { s: Math.PI / 2 } } })!;
    expect(n.sManual).toBe(true);
    expect(n.s.y).toBeCloseTo(100);
  });
});
