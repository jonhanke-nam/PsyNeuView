import { describe, expect, it } from "vitest";
import { Grid, hump, MAX_NUDGE, movePieces, NO_MOVE, sample, separateCourses, splitAt, type CourseIn, type SolidBox } from "./separateCourses";
import { samplePieces } from "./showGraphLayout";
import { sharpestCorner } from "./layoutAgreement";
import { resample, smoothness } from "./curveSmoothness";

// #389: show_graph's own overlapping lines are nudged apart, by at most
// MAX_NUDGE, smoothly (#416), once per layout.
type P = { x: number; y: number };
type Cubic = [P, P, P, P];
const line = (a: P, b: P): Cubic => [a, { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 }, { x: a.x + (2 * (b.x - a.x)) / 3, y: a.y + (2 * (b.y - a.y)) / 3 }, b];
const box = (id: string, cx: number, cy: number, w = 100, h = 40): SolidBox => ({ id, x: cx - w / 2, y: cy - h / 2, w, h });
const pts = (pieces: Cubic[]) => resample(samplePieces(pieces, 40), 2);

/** The furthest any point of `b` is from the nearest point of `a`. */
function furthest(a: P[], b: P[]) {
  let worst = 0;
  for (const p of b) worst = Math.max(worst, Math.min(...a.map((q) => Math.hypot(p.x - q.x, p.y - q.y))));
  return worst;
}
/** How much of `a` runs within 5 units of `b`. */
function together(a: P[], b: P[]) {
  return a.filter((p) => b.some((q) => Math.hypot(p.x - q.x, p.y - q.y) <= 5)).length * 2;
}

describe("separating show_graph's own overlapping lines", () => {
  // Two nodes 300 apart, joined both ways along one straight course (Botvinick's
  // pairs of opposite arrows, as Graphviz can draw them).
  const nodes = [box("A", 0, 0), box("B", 0, 300)];
  const ab: CourseIn = { id: "ab", s: "A", t: "B", pieces: [line({ x: 0, y: 20 }, { x: 0, y: 280 })] };
  const ba: CourseIn = { id: "ba", s: "B", t: "A", pieces: [line({ x: 0, y: 280 }, { x: 0, y: 20 })] };

  it("draws two lines on one course apart, by no more than the cap", () => {
    const { moved } = separateCourses([ab, ba], nodes);
    const a = pts(moved.get("ab") ?? ab.pieces), b = pts(moved.get("ba") ?? ba.pieces);
    expect(together(a, b)).toBeLessThan(30);
    expect(furthest(pts(ab.pieces), a)).toBeLessThanOrEqual(MAX_NUDGE + 0.5);
    expect(furthest(pts(ba.pieces), b)).toBeLessThanOrEqual(MAX_NUDGE + 0.5);
  });

  it("moves them smoothly: no wiggles, no hooks, at most one more change of direction", () => {
    const { moved } = separateCourses([ab, ba], nodes);
    for (const pieces of moved.values()) {
      const s = smoothness(pts(pieces), { step: 2 });
      expect(s.wiggles).toBe(0);
      expect(s.hooks).toBe(0);
      expect(s.changes).toBeLessThanOrEqual(1);
    }
  });

  it("keeps the ends on the nodes' outlines and the pieces joined", () => {
    const { moved } = separateCourses([ab, ba], nodes);
    for (const pieces of moved.values()) {
      for (const end of [pieces[0][0], pieces[pieces.length - 1][3]]) {
        const n = end.y < 150 ? nodes[0] : nodes[1];
        const cy = n.y + n.h / 2;
        // On the oval: (x/a)² + (y/b)² = 1.
        expect(((end.x - 0) / 50) ** 2 + ((end.y - cy) / 20) ** 2).toBeCloseTo(1, 1);
      }
      for (let k = 1; k < pieces.length; k++) expect(pieces[k][0]).toEqual(pieces[k - 1][3]);
    }
  });

  it("leaves lines that are already apart exactly as show_graph draws them", () => {
    const left: CourseIn = { id: "l", s: "A", t: "B", pieces: [line({ x: -30, y: 15 }, { x: -30, y: 285 })] };
    const right: CourseIn = { id: "r", s: "A", t: "B", pieces: [line({ x: 30, y: 15 }, { x: 30, y: 285 })] };
    expect(separateCourses([left, right], nodes).moved.size).toBe(0);
  });

  it("never moves a line into a node it doesn't join", () => {
    // A third node right beside the course, on both sides: there is no room to bow.
    const tight = [...nodes, box("L", -60, 150, 100, 60), box("R", 60, 150, 100, 60)];
    const { moved } = separateCourses([ab, ba], tight);
    for (const pieces of moved.values()) {
      for (const p of pts(pieces)) {
        for (const n of tight.slice(2)) {
          const inside = ((p.x - n.x - n.w / 2) / (n.w / 2 - 3)) ** 2 + ((p.y - n.y - n.h / 2) / (n.h / 2 - 3)) ** 2 < 1;
          expect(inside).toBe(false);
        }
      }
    }
  });

  it("keeps a line off a self-loop it would be moved onto", () => {
    // A loop drawn just left of the course: the line may only move right.
    const loop = Array.from({ length: 60 }, (_, k) => ({ x: -9, y: 100 + k * 2 }));
    const { moved } = separateCourses([ab, ba], nodes, [loop]);
    for (const pieces of moved.values()) expect(together(pts(pieces), loop)).toBeLessThan(30);
  });

  it("is a single hump, level at its peak", () => {
    expect(hump(0)).toBe(0);
    expect(hump(1)).toBe(0);
    expect(hump(0.5)).toBeCloseTo(1, 9);
    expect(hump(0.3, 0.3)).toBeCloseTo(1, 9);
    for (const peak of [0.2, 0.5, 0.8]) {
      let last = 0, rising = true, turns = 0;
      for (let u = 0.01; u < 1; u += 0.01) {
        const h = hump(u, peak);
        if (rising && h < last) { rising = false; turns++; }
        if (!rising) expect(h).toBeLessThanOrEqual(last + 1e-12);
        last = h;
      }
      expect(turns).toBe(1);
    }
  });
});

describe("moving a course without turning its joints (#771)", () => {
  // A long piece that ends in a short handle, then a long one: EGO's COMBINED
  // SCORES lines, where moving the handles by thirds of the piece turned a
  // smooth joint by up to 68 degrees.
  const uneven: Cubic[] = [
    [{ x: 0, y: 0 }, { x: 130, y: 20 }, { x: 345.7, y: 52 }, { x: 350, y: 53 }],
    [{ x: 350, y: 53 }, { x: 354.3, y: 54 }, { x: 440, y: 100 }, { x: 490, y: 130 }],
  ];

  it("keeps a smooth joint smooth, however uneven the pieces", () => {
    expect(sharpestCorner(uneven)).toBeLessThan(1);
    const moves = [
      { ...NO_MOVE, d0: { x: 0, y: 6 } },
      { ...NO_MOVE, d1: { x: -6, y: 0 } },
      { ...NO_MOVE, bow: 10, normal: { x: -0.2, y: 0.98 }, peak: 0.4 },
    ];
    for (const m of moves) expect(sharpestCorner(movePieces(uneven, m))).toBeLessThan(2);
  });

  it("moves a one-piece course by the bow asked for, adding a joint at its peak only where it must", () => {
    const one = [line({ x: 0, y: 0 }, { x: 300, y: 0 })];
    const bowed = movePieces(one, { ...NO_MOVE, bow: 12, normal: { x: 0, y: 1 }, peak: 0.2 });
    expect(bowed.length).toBeLessThanOrEqual(2);
    const ys = sample(bowed).pts.map((p) => p.y);
    expect(Math.max(...ys)).toBeGreaterThan(11);
    expect(Math.max(...ys)).toBeLessThan(13);
    expect(movePieces(one, { ...NO_MOVE, d0: { x: 0, y: 5 } })).toHaveLength(1);
  });

  it("splits a course at a share of its length without changing it, and not where a joint already is", () => {
    const split = splitAt(uneven, [0.3]);
    expect(split).toHaveLength(3);
    expect(furthest(pts(uneven), pts(split))).toBeLessThan(0.5);
    const { pieceU } = sample(split);
    expect(pieceU[0][1]).toBeCloseTo(0.3, 2);
    expect(splitAt(split, [0.3])).toHaveLength(3);
  });
});

describe("two ends on one point of a node (#771)", () => {
  it("slides one along the outline, so they read as two", () => {
    // Two lines into A's top, 8 apart and crossing just before it. The spread
    // swaps them, each by at most 6 units, which leaves them 4 apart.
    const nodes = [box("A", 0, 0), box("B", -200, -300), box("C", 200, -300)];
    const courses: CourseIn[] = [
      { id: "b", s: "B", t: "A", pieces: [line({ x: -200, y: -280 }, { x: 4, y: -20 })] },
      { id: "c", s: "C", t: "A", pieces: [line({ x: 200, y: -280 }, { x: -4, y: -20 })] },
    ];
    const { moved } = separateCourses(courses, nodes);
    const ends = courses.map((c) => (moved.get(c.id) ?? c.pieces).slice(-1)[0][3]);
    expect(Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y)).toBeGreaterThanOrEqual(5);
  });
});

describe("Grid (#771)", () => {
  it("a line moved in it is found exactly as in a grid made afresh, in the same order", () => {
    const line = (y: number, slope = 0) => Array.from({ length: 60 }, (_, k) => ({ x: k * 3, y: y + k * slope }));
    const before = [line(0), line(4), line(9, 0.2)];
    const after = [line(0), line(14, -0.1), line(9, 0.2)];
    const moved = new Grid(before, 24);
    moved.move(1, after[1]);
    const fresh = new Grid(after, 24);
    const found = (g: Grid) => {
      const out: [number, number][] = [];
      for (const p of line(6, 0.1)) g.near(p, 0, 12, (e, k) => out.push([e, k]));
      return out;
    };
    expect(found(fresh).length).toBeGreaterThan(50);
    expect(found(moved)).toEqual(found(fresh));
  });
});
