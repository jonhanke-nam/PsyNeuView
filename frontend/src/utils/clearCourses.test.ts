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

/** Two bundled models' lines and nodes, at gaps other than the default 8. */
describe("clearCourses at the other gaps offered (#771)", () => {
  const line = (s: string, t: string, pieces: Cubic[]) => ({ id: `${s}>${t}`, pieces, original: pieces, s, t });

  it("keeps a gap of 16 where the line beside it would need its hump near its own end (the horse race)", () => {
    const nodes: SolidBox[] = [
      { id: "COLORS_INPUT", x: 198, y: 258.6, w: 171, h: 44, shape: "oval" },
      { id: "WORDS_INPUT", x: 387, y: 258.6, w: 164, h: 44, shape: "oval" },
      { id: "TASK_INPUT", x: 40, y: 258.6, w: 140, h: 44, shape: "oval" },
      { id: "COLORS HIDDEN", x: 201, y: 40, w: 165, h: 165, shape: "doublecircle" },
      { id: "RESPONSE", x: 425.7, y: 60, w: 125, h: 125, shape: "doublecircle" },
      { id: "WORDS HIDDEN", x: 609.2, y: 42.5, w: 160, h: 160, shape: "doublecircle" },
      { id: "TASK", x: 61.9, y: 78, w: 89, h: 89, shape: "doublecircle" },
    ];
    const courses = [
      line("WORDS_INPUT", "WORDS HIDDEN", [
        [P(509, 261.4), P(529.9, 245.2), P(559.2, 227.4), P(584.2, 210)],
        [P(584.2, 210), P(592.7, 204.1), P(601.4, 197.6), P(609.9, 191)],
        [P(609.9, 191), P(616.3, 185.8), P(622.8, 180.7), P(629.3, 175.5)],
      ]),
      line("TASK", "WORDS HIDDEN", [
        [P(129.9, 160.2), P(143.1, 185.2), P(163.6, 214.9), P(191.4, 229.6)],
        [P(191.4, 229.6), P(230.3, 250.3), P(543.7, 252.9), P(583.7, 234.9)],
        [P(583.7, 234.9), P(598.4, 228.2), P(612.1, 218.1), P(624.3, 206.5)],
        [P(624.3, 206.5), P(630.5, 200.3), P(636.7, 194), P(642.9, 187.7)],
      ]),
      line("WORDS HIDDEN", "TASK", [
        [P(649.7, 191.7), P(630.7, 214.6), P(606.6, 237.5), P(578.7, 249.6)],
        [P(578.7, 249.6), P(539.3, 266.8), P(229, 267.3), P(190.4, 247.6)],
        [P(190.4, 247.6), P(160.7, 232.4), P(138.4, 202.5), P(123.3, 175.9)],
        [P(123.3, 175.9), P(121.5, 172.4), P(119.6, 169), P(117.7, 165.5)],
      ]),
    ];
    const { moved } = clearCourses(courses, nodes, 16);
    for (const c of courses) {
      for (const n of nodes) {
        if (n.id !== c.s && n.id !== c.t) expect(least(moved.get(c.id)?.pieces ?? c.pieces, n)).toBeGreaterThanOrEqual(15.5);
      }
    }
  });

  it("doesn't leave two lines running along each other at a gap of 6 (the Stroop model)", () => {
    const nodes: SolidBox[] = [
      { id: "COLOR INPUT", x: 253.3, y: 247.9, w: 154, h: 44, shape: "oval" },
      { id: "WORD INPUT", x: 425.3, y: 247.9, w: 146, h: 44, shape: "oval" },
      { id: "TASK INPUT", x: 100.1, y: 247.9, w: 134, h: 44, shape: "oval" },
      { id: "COLOR HIDDEN", x: 252.8, y: 40, w: 155, h: 155, shape: "doublecircle" },
      { id: "RESPONSE", x: 467, y: 55, w: 125, h: 125, shape: "doublecircle" },
      { id: "WORD HIDDEN", x: 650.1, y: 42.5, w: 150, h: 150, shape: "doublecircle" },
      { id: "TASK DEMAND", x: 40, y: 42, w: 151, h: 151, shape: "doublecircle" },
    ];
    const courses = [
      line("TASK DEMAND", "WORD HIDDEN", [
        [P(167.4, 172.4), P(188, 191.4), P(213.3, 210.4), P(240.3, 220.6)],
        [P(240.3, 220.6), P(280.7, 235.9), P(586.3, 242.5), P(625.5, 224.7)],
        [P(625.5, 224.7), P(639.7, 218.3), P(653, 208.4), P(664.8, 197.2)],
        [P(664.8, 197.2), P(670.7, 191.2), P(676.6, 185.2), P(682.5, 179.2)],
      ]),
      line("WORD HIDDEN", "TASK DEMAND", [
        [P(688.6, 182.6), P(670.4, 204.9), P(647.3, 227.2), P(620.4, 239)],
        [P(620.4, 239), P(582.2, 255.8), P(282.8, 252.9), P(243.5, 238)],
        [P(243.5, 238), P(218.8, 228.6), P(195.6, 212.5), P(175.7, 195.1)],
        [P(175.7, 195.1), P(170, 189.9), P(164.2, 184.6), P(158.4, 179.3)],
      ]),
    ];
    const { moved } = clearCourses(courses, nodes, 6);
    const [a, b] = courses.map((x) => resample(sample(moved.get(x.id)?.pieces ?? x.pieces).pts, 2));
    // Under 5 apart for over 30 units is an overlap (nothingHidden.ts); the points are 2 apart.
    const close = a.filter((p) => Math.min(...b.map((q) => Math.hypot(p.x - q.x, p.y - q.y))) < 5);
    expect(close.length * 2).toBeLessThanOrEqual(30);
  });
});
