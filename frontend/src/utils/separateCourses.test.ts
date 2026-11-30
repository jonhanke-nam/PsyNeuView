import { describe, expect, it } from "vitest";
import { hump, MAX_NUDGE, separateCourses, type CourseIn, type SolidBox } from "./separateCourses";
import { samplePieces } from "./showGraphLayout";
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
