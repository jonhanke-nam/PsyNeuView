import { describe, expect, it } from "vitest";
import { clearCourses, gapTo, outlineOf, splinePieces } from "./clearCourses";
import { sample, MAX_NUDGE, type Cubic, type SolidBox } from "./separateCourses";
import { sharpestCorner } from "./layoutAgreement";
import { resample, smoothness } from "./curveSmoothness";

const P = (x: number, y: number) => ({ x, y });
/** A straight course as one Bézier piece. */
const straight = (a: { x: number; y: number }, b: { x: number; y: number }): Cubic[] => [
  [a, P(a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3), P(a.x + (2 * (b.x - a.x)) / 3, a.y + (2 * (b.y - a.y)) / 3), b],
];

// Two nodes at the ends, and one between them whose top the line runs along:
// the horse race's WORDS HIDDEN → TASK over COLORS_INPUT, in miniature.
const A: SolidBox = { id: "A", x: 0, y: 80, w: 100, h: 40 };
const B: SolidBox = { id: "B", x: 500, y: 80, w: 100, h: 40 };
const C: SolidBox = { id: "C", x: 230, y: 103, w: 140, h: 50 };
const solid = [A, B, C];

/** The least gap between a course and a node. */
const least = (pieces: Cubic[], box: SolidBox) => {
  const o = outlineOf(box);
  return Math.min(...sample(pieces).pts.map((p) => gapTo(p, o, 1000)));
};

describe("clearCourses (#525)", () => {
  it("bows a line grazing a node away by one smooth bend, at least the gap clear", () => {
    const pieces = straight(P(100, 100), P(500, 100)); // 3 units above C's top
    expect(least(pieces, C)).toBeLessThan(4);
    const { moved, left } = clearCourses([{ id: "e", pieces, original: pieces, s: "A", t: "B" }], solid, 8);
    expect(left).toEqual([]);
    const got = moved.get("e")!;
    expect(got.how).toBe("bowed");
    expect(least(got.pieces, C)).toBeGreaterThanOrEqual(7.5);
    // Its ends stay on their nodes, it moves away from C (up), within the gap plus the budget.
    expect(got.pieces[0][0]).toEqual(P(100, 100));
    expect(got.pieces[got.pieces.length - 1][3]).toEqual(P(500, 100));
    const after = sample(got.pieces).pts;
    // The course was the line y = 100: how far it moved is how far it is off it.
    const most = Math.max(...after.map((p) => Math.abs(p.y - 100)));
    expect(most).toBeLessThanOrEqual(8 + MAX_NUDGE + 0.5);
    expect(Math.min(...after.map((p) => p.y))).toBeLessThan(100);
    // One hump: no wiggles, no hooks, at most one more change of direction.
    const sm = smoothness(resample(after, 2), { step: 2 });
    expect(sm.wiggles).toBe(0);
    expect(sm.hooks).toBe(0);
  });

  it("bows it in a few pieces, with no corner (#771)", () => {
    const pieces = straight(P(100, 100), P(500, 100));
    const got = clearCourses([{ id: "e", pieces, original: pieces, s: "A", t: "B" }], solid, 8).moved.get("e")!;
    // It was cut into pieces of 30 units first: fourteen of them here.
    expect(got.pieces.length).toBeLessThanOrEqual(4);
    expect(sharpestCorner(got.pieces)).toBeLessThan(1);
  });

  it("lifts the lines beside it too, each no further than keeps them apart (#771)", () => {
    // Three lines along one corridor over C, the lowest too near it: each is
    // lifted off the next, and the last needs less than the first.
    const at = (y: number, id: string) => {
      const pieces = straight(P(100, y), P(500, y));
      return { id, pieces, original: pieces, s: "A", t: "B" };
    };
    const courses = [at(100, "low"), at(93, "mid"), at(86, "top")];
    const { moved, left } = clearCourses(courses, solid, 8);
    expect(left).toEqual([]);
    const lines = courses.map((c) => sample(moved.get(c.id)?.pieces ?? c.pieces).pts);
    expect(least(moved.get("low")!.pieces, C)).toBeGreaterThanOrEqual(7.5);
    for (const [a, b] of [[0, 1], [1, 2]]) {
      const nearest = Math.min(...lines[a].slice(10, -10).map((p) => Math.min(...lines[b].map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
      expect(nearest).toBeGreaterThan(5);
    }
    const rise = (pts: { y: number }[], from: number) => Math.max(...pts.map((p) => from - p.y));
    expect(rise(lines[2], 86)).toBeLessThan(rise(lines[0], 100));
  });

  it("follows the setting: a bigger gap moves the line further", () => {
    const pieces = straight(P(100, 100), P(500, 100));
    for (const gap of [4, 16]) {
      const got = clearCourses([{ id: "e", pieces, original: pieces, s: "A", t: "B" }], solid, gap).moved.get("e")!;
      expect(least(got.pieces, C)).toBeGreaterThanOrEqual(gap - 0.5);
    }
  });

  it("leaves a line alone when the gap is 0, or it already keeps the gap", () => {
    const grazing = straight(P(100, 100), P(500, 100));
    expect(clearCourses([{ id: "e", pieces: grazing, original: grazing, s: "A", t: "B" }], solid, 0).moved.size).toBe(0);
    const clear = straight(P(100, 90), P(500, 90)); // 13 above C
    expect(clearCourses([{ id: "e", pieces: clear, original: clear, s: "A", t: "B" }], solid, 8).moved.size).toBe(0);
  });

  it("never counts the line's own ends", () => {
    const pieces = straight(P(100, 100), P(500, 100));
    const res = clearCourses([{ id: "e", pieces, original: pieces, s: "A", t: "B" }], [A, B], 8);
    expect(res.moved.size).toBe(0);
  });

  it("reroutes a line a bow can't clear (through the node's middle) around it", () => {
    const pieces = straight(P(100, 128), P(500, 128)); // through C's middle
    const { moved, left } = clearCourses([{ id: "e", pieces, original: pieces, s: "A", t: "B" }], solid, 8);
    const got = moved.get("e")!;
    expect(got.how).toBe("rerouted");
    expect(left).toEqual([]);
    expect(least(got.pieces, C)).toBeGreaterThanOrEqual(7.5);
    const sm = smoothness(resample(sample(got.pieces).pts, 2), { step: 2 });
    expect(sm.wiggles).toBe(0);
    expect(sm.hooks).toBe(0);
  });

  it("bows no more than the gap plus the separation's budget, and reroutes past that", () => {
    // 3 units into C's top: a bow needs about 3 + 8 (+1), within 8 + 12.
    const into = straight(P(100, 106), P(500, 106));
    expect(clearCourses([{ id: "e", pieces: into, original: into, s: "A", t: "B" }], solid, 8).moved.get("e")?.how).toBe("bowed");
    // 14 units in: more than 8 + 12 of bow, so it goes around.
    const deep = straight(P(100, 117), P(500, 117));
    expect(clearCourses([{ id: "e", pieces: deep, original: deep, s: "A", t: "B" }], solid, 8).moved.get("e")?.how).toBe("rerouted");
  });

  it("draws a spline through the points, ends exactly on them", () => {
    const ps = splinePieces([P(0, 0), P(50, 20), P(100, 0)]);
    expect(ps).toHaveLength(2);
    expect(ps[0][0]).toEqual(P(0, 0));
    expect(ps[1][3]).toEqual(P(100, 0));
  });
});

// #572: a learned projection's diamond (learning shown) is a node like any
// other. TD Learning in miniature: a wide, flat diamond D whose right tip
// pokes past the course from S up to T (Action Selection → PredictionError).
describe("clearCourses: a learned projection's diamond (#572)", () => {
  const D: SolidBox = { id: "D", x: 0, y: 100, w: 600, h: 40, shape: "diamond" };
  const S: SolidBox = { id: "S", x: 400, y: 260, w: 100, h: 40 };
  const T: SolidBox = { id: "T", x: 560, y: -60, w: 120, h: 40 };

  it("a line through the diamond's tip is moved the gap clear of it, smoothly", () => {
    const through = straight(P(470, 260), P(610, -20)); // 60 inside the tip, at its row
    expect(least(through, D)).toBe(0);
    const { moved, left } = clearCourses([{ id: "e", pieces: through, original: through, s: "S", t: "T" }], [D, S, T], 8);
    expect(left).toEqual([]);
    const got = moved.get("e")!;
    expect(got).toBeDefined();
    expect(least(got.pieces, D)).toBeGreaterThanOrEqual(7.5);
    const sm = smoothness(resample(sample(got.pieces).pts, 2), { step: 2 });
    expect(sm.wiggles).toBe(0);
    expect(sm.hooks).toBe(0);
  });

  it("is measured by its own outline: a line clear of the diamond is left alone, inside its box's oval or not", () => {
    // 12 above the diamond where the line is closest, 4 from the oval round its box (which isn't drawn).
    const A: SolidBox = { id: "A", x: 380, y: 80, w: 100, h: 40 };
    const B: SolidBox = { id: "B", x: 620, y: 80, w: 100, h: 40 };
    const past = straight(P(480, 100), P(620, 100));
    expect(least(past, D)).toBeGreaterThan(9);
    expect(clearCourses([{ id: "e", pieces: past, original: past, s: "A", t: "B" }], [D, A, B], 8).moved.size).toBe(0);
  });
});
