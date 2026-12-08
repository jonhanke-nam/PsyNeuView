/**
 * Gently separate show_graph's own overlapping courses (#389), for the Like
 * show_graph layout.
 *
 * show_graph (Graphviz) sometimes runs two lines along one corridor, or
 * brings several into a node at one point. Drawn exactly, a reader can't
 * tell them apart (design principle 3). This nudges such lines apart by at
 * most MAX_NUDGE units, and leaves every other line exactly as show_graph
 * draws it. It is the smooth design from the #389/#416 study:
 *
 *   - **Ends spread** (A′): ends crowded on one side of a node are moved
 *     apart along its outline, and the move is blended evenly along the
 *     whole line (δ·(1 − s/L)), so a straight line stays straight and a curve
 *     keeps its bends.
 *   - **Single bows** (C′): a line running along others is moved by one
 *     hump, zero at both ends and peaking where it runs along them, in one
 *     fixed direction across them. Each takes its own lane among the lines
 *     it runs along, in the order they lie across, at least LANE_MIN apart
 *     and within ±MAX_NUDGE.
 *
 * Never point by point, so it can't ripple (#416). A line's move is kept only
 * if it enters no other node, has no wiggles or hooks, changes direction at
 * most once more than show_graph's own course, and leaves the line touching
 * the others less than before. It runs once, when the layout is made, not
 * while a node is dragged.
 *
 * #597: the moves that pass are compared by the routing order
 * (utils/routeScore.ts). Every move here stays within MAX_NUDGE, so it still
 * counts as show_graph's own course (goal ½). A move never enters a node
 * (`acceptable`); keeping the gap from nodes (the rest of goal 0) is the
 * clearance pass's, which runs next. A lane given up, or an end left
 * crowded, is overlap (goal 1), so the fullest move that passes wins: the
 * rule this pass already kept, now stated through the score. (Measured on
 * the ratchet's models, choosing a gentler bow by length, or checking the
 * gap here, left more lines on lines after the clearance pass, not fewer.)
 *
 * The move is applied to the Bézier pieces' control points, so the course is
 * still drawn as show_graph's own pieces, displaced.
 */
import { resample, smoothness } from "./curveSmoothness";
import { boundaryDir, type NodeShape } from "./nodeShape";
import { bestRoute, lengthOf } from "./routeScore";

interface Point {
  x: number;
  y: number;
}
export type Cubic = [Point, Point, Point, Point];

/** The most any point of a course moves: the owner's "about 12 px". */
export const MAX_NUDGE = 12;
/** The most an end moves, leaving the rest of MAX_NUDGE for a bow. */
const END_NUDGE = MAX_NUDGE / 2;
/** How far apart crowded ends are spread along a node's outline. */
const END_GAP = 14;
/** Lines this close, running the same way, are taken to run together. */
const NEAR = 9;
/** How far apart a bow aims to leave two lines that ran together. */
const BOW_GAP = 20;
/** Running together for less than this is a crossing, left alone. */
const MIN_RUN = 20;
/** Two strokes this close read as one (the #389 score's tolerance). */
const TOUCH = 5;
const ROUNDS = 2;
/** Lanes are at least this far apart: a little over two strokes' tolerance. */
const LANE_MIN = 6;
/** How far from each end a line is left out of finding what it runs along. */
const END_ZONE = 30;
const arcLength = (pts: Point[]) => {
  let l = 0;
  for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  return l;
};
const COS30 = Math.cos((30 * Math.PI) / 180);

export interface CourseIn {
  id: string;
  pieces: Cubic[];
  /** The nodes at the course's two ends. */
  s: string;
  t: string;
}

export interface SolidBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape?: NodeShape;
}

/** A course's sample: where it is, and how far along the line (0..1). */
interface Sampled {
  pts: Point[];
  u: number[];
  /** Each piece's share of the line: [from, to] in u. */
  pieceU: [number, number][];
}

function bez([p0, p1, p2, p3]: Cubic, t: number): Point {
  const v = 1 - t;
  const a = v * v * v, b = 3 * v * v * t, c = 3 * v * t * t, d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** Sample pieces about every 3 units, with each sample's share of the length. */
export function sample(pieces: Cubic[]): Sampled {
  const pts: Point[] = [pieces[0][0]];
  const s: number[] = [0];
  const ends: number[] = [0];
  for (const c of pieces) {
    const est = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) +
      Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
    const n = Math.max(2, Math.ceil(est / 3));
    for (let k = 1; k <= n; k++) {
      const p = bez(c, k / n);
      const q = pts[pts.length - 1];
      s.push(s[s.length - 1] + Math.hypot(p.x - q.x, p.y - q.y));
      pts.push(p);
    }
    ends.push(s[s.length - 1]);
  }
  const L = s[s.length - 1] || 1;
  return {
    pts,
    u: s.map((v) => v / L),
    pieceU: pieces.map((_, i) => [ends[i] / L, ends[i + 1] / L] as [number, number]),
  };
}

/**
 * A course's move: its two ends' shifts blended along it, and one bow along
 * `normal`, peaking at `peak` (a share of the line).
 */
export interface Move {
  d0: Point;
  d1: Point;
  bow: number;
  normal: Point;
  peak: number;
}
export const NO_MOVE: Move = { d0: { x: 0, y: 0 }, d1: { x: 0, y: 0 }, bow: 0, normal: { x: 0, y: 0 }, peak: 0.5 };

/**
 * One hump, 0 at both ends and 1 at `peak`, level at its top: a quarter sine
 * up to the peak and another down from it. At `peak` 0.5 it is sin(πu).
 */
export function hump(u: number, peak = 0.5): number {
  if (u <= 0 || u >= 1) return 0;
  return u <= peak ? Math.sin((Math.PI / 2) * (u / peak)) : Math.sin((Math.PI / 2) * ((1 - u) / (1 - peak)));
}

const shiftAt = (m: Move, u: number): Point => {
  const h = m.bow ? m.bow * hump(u, m.peak) : 0;
  return {
    x: m.d0.x * (1 - u) + m.d1.x * u + m.normal.x * h,
    y: m.d0.y * (1 - u) + m.d1.y * u + m.normal.y * h,
  };
};

/**
 * The pieces moved: each control point by the shift at its share of the
 * line. The shift is close to linear over a piece, so this moves the curve
 * as the shift says (Bézier pieces reproduce a linear move exactly).
 */
export function movePieces(pieces: Cubic[], pieceU: [number, number][], m: Move): Cubic[] {
  return pieces.map((c, i) => {
    const [ua, ub] = pieceU[i];
    return c.map((p, k) => {
      const d = shiftAt(m, ua + ((ub - ua) * k) / 3);
      return { x: p.x + d.x, y: p.y + d.y };
    }) as Cubic;
  });
}

const insideOval = (p: Point, b: SolidBox, inset = 3) => {
  const a = b.w / 2 - inset, c = b.h / 2 - inset;
  return a > 0 && c > 0 && ((p.x - b.x - b.w / 2) / a) ** 2 + ((p.y - b.y - b.h / 2) / c) ** 2 < 1;
};

/** Where on its node's outline a ray from the centre through `p` leaves it. */
function onOutline(b: SolidBox, p: Point): Point {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = b.w / 2, c = b.h / 2;
  const dx = (p.x - cx) / (a || 1), dy = (p.y - cy) / (c || 1);
  const len = Math.hypot(dx, dy) || 1;
  const [nx, ny] = boundaryDir(b.shape ?? "oval", dx / len, dy / len);
  return { x: cx + nx * a, y: cy + ny * c };
}

/** Samples of every line in a grid, for finding what runs near what. */
export class Grid {
  private cells = new Map<number, number[]>();
  constructor(private lines: Point[][], private cell: number) {
    lines.forEach((pts, e) => {
      for (let k = 0; k < pts.length; k++) {
        const key = this.key(Math.floor(pts[k].x / cell), Math.floor(pts[k].y / cell));
        const list = this.cells.get(key);
        if (list) list.push(e, k);
        else this.cells.set(key, [e, k]);
      }
    });
  }
  private key(gx: number, gy: number) {
    return (gx + 50000) * 100000 + (gy + 50000);
  }
  /** The other lines' samples within `r` of `p` (r ≤ cell). */
  near(p: Point, self: number, r: number, visit: (e: number, k: number, d: number) => void) {
    const gx = Math.floor(p.x / this.cell), gy = Math.floor(p.y / this.cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(gx + dx, gy + dy));
        if (!list) continue;
        for (let q = 0; q < list.length; q += 2) {
          const e = list[q];
          if (e === self) continue;
          const o = this.lines[e][list[q + 1]];
          const d = Math.hypot(p.x - o.x, p.y - o.y);
          if (d <= r) visit(e, list[q + 1], d);
        }
      }
    }
  }
  /** Whether any other line comes within `r` of `p`. */
  any(p: Point, self: number, r: number): boolean {
    const gx = Math.floor(p.x / this.cell), gy = Math.floor(p.y / this.cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.cells.get(this.key(gx + dx, gy + dy));
        if (!list) continue;
        for (let q = 0; q < list.length; q += 2) {
          if (list[q] === self) continue;
          const o = this.lines[list[q]][list[q + 1]];
          if (Math.abs(p.x - o.x) <= r && Math.abs(p.y - o.y) <= r && Math.hypot(p.x - o.x, p.y - o.y) <= r) return true;
        }
      }
    }
    return false;
  }
}

/** How much of `pts` (in samples) runs within `r` (TOUCH) of another line. */
function touching(pts: Point[], self: number, grid: Grid, r = TOUCH): number {
  let n = 0;
  for (const p of pts) if (grid.any(p, self, r)) n++;
  return n;
}

type Side = "top" | "bottom" | "left" | "right";

function sideOf(b: SolidBox, p: Point): { side: Side; u: number } {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const nx = (p.x - cx) / (b.w / 2 || 1), ny = (p.y - cy) / (b.h / 2 || 1);
  // Ovals are wide: most ends are on the top or bottom; only clearly sideways ones go left/right.
  if (Math.abs(nx) > 0.92 && Math.abs(ny) < 0.45) return { side: nx < 0 ? "left" : "right", u: Math.max(-1, Math.min(1, ny)) };
  return { side: ny < 0 ? "top" : "bottom", u: Math.max(-1, Math.min(1, nx)) };
}

function onSide(b: SolidBox, side: Side, u: number): Point {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = b.w / 2, c = b.h / 2;
  const r = Math.sqrt(Math.max(0, 1 - u * u));
  const p =
    side === "top" ? { x: cx + u * a, y: cy - c * r }
    : side === "bottom" ? { x: cx + u * a, y: cy + c * r }
    : side === "left" ? { x: cx - a * r, y: cy + u * c }
    : { x: cx + a * r, y: cy + u * c };
  return onOutline(b, p);
}

/** A point some way along the line from an end: which way it heads. */
function ahead(pts: Point[], fromStart: boolean, dist = 60): Point {
  let s = 0;
  const n = pts.length;
  for (let i = 1; i < n; i++) {
    const a = pts[fromStart ? i - 1 : n - i], b = pts[fromStart ? i : n - 1 - i];
    s += Math.hypot(b.x - a.x, b.y - a.y);
    if (s >= dist) return b;
  }
  return pts[fromStart ? n - 1 : 0];
}

const capped = (d: Point, max = MAX_NUDGE): Point => {
  const l = Math.hypot(d.x, d.y);
  return l > max ? { x: (d.x * max) / l, y: (d.y * max) / l } : d;
};

/**
 * A′: each end's shift along its node's outline, where ends crowd one side.
 * Ends already END_GAP apart don't move; a crowded run of ends is spread
 * evenly about where it was, in the order the lines head off, ties broken
 * the same way at both ends so a pair runs side by side.
 */
function endShifts(courses: CourseIn[], sampled: Sampled[], boxes: Map<string, SolidBox>): Map<string, Point> {
  type End = { i: number; start: boolean; box: SolidBox; side: Side; u: number; key: number; tie: string };
  const groups = new Map<string, End[]>();
  courses.forEach((c, i) => {
    const pts = sampled[i].pts;
    for (const start of [true, false]) {
      const box = boxes.get(start ? c.s : c.t);
      if (!box) continue;
      const p = start ? pts[0] : pts[pts.length - 1];
      const { side, u } = sideOf(box, p);
      const far = ahead(pts, start);
      const key = side === "top" || side === "bottom" ? far.x : far.y;
      const tie = [c.s, c.t].sort().join("|") + "|" + c.id;
      const k = `${box.id}|${side}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push({ i, start, box, side, u, key, tie });
    }
  });
  const out = new Map<string, Point>();
  for (const ends of groups.values()) {
    if (ends.length < 2) continue;
    ends.sort((p, q) => p.u - q.u || p.key - q.key || (p.tie < q.tie ? -1 : 1));
    const b = ends[0].box;
    const half = (ends[0].side === "top" || ends[0].side === "bottom" ? b.w : b.h) / 2;
    const du = END_GAP / (half || 1);
    // Runs of ends closer than the gap to the one before.
    const runs: End[][] = [];
    for (const e of ends) {
      const run = runs[runs.length - 1];
      if (run && e.u - run[run.length - 1].u < du) run.push(e);
      else runs.push([e]);
    }
    for (const run of runs) {
      if (run.length < 2) continue;
      // In a run, order by where the lines head off, so they don't cross.
      run.sort((p, q) => p.key - q.key || (p.tie < q.tie ? -1 : 1));
      const mean = run.reduce((s, e) => s + e.u, 0) / run.length;
      run.forEach((e, k) => {
        const u = Math.max(-0.85, Math.min(0.85, mean + (k - (run.length - 1) / 2) * du));
        const pts = sampled[e.i].pts;
        const old = e.start ? pts[0] : pts[pts.length - 1];
        const to = onSide(e.box, e.side, u);
        out.set(`${e.i}|${e.start ? "s" : "t"}`, capped({ x: to.x - old.x, y: to.y - old.y }, END_NUDGE));
      });
    }
  }
  return out;
}

export interface Separation {
  /** The moved courses, by id; a course left as show_graph draws it isn't here. */
  moved: Map<string, Cubic[]>;
  /** How long it took, in milliseconds. */
  ms: number;
}

/**
 * Nudge apart the courses that run on top of each other (see the top of this
 * file). `boxes` are the solid nodes (not composition frames): no course may
 * be moved into one it doesn't join. `fixed` are lines that stay where they
 * are (self-loops, drawn on their node): a course may not be moved onto one.
 */
export function separateCourses(input: CourseIn[], solid: SolidBox[], fixed: Point[][] = []): Separation {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const courses = [...input].filter((c) => c.pieces.length).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const boxes = new Map(solid.map((b) => [b.id, b]));
  const sampled = courses.map((c) => sample(c.pieces));
  // show_graph's own changes of direction, the most each line may have plus one.
  const smooth = (pts: Point[]) => smoothness(resample(pts, 2), { step: 2 });
  const ownChanges = sampled.map((s) => smooth(s.pts).changes);
  const moves: Move[] = courses.map(() => NO_MOVE);
  let current = sampled.map((s) => s.pts);

  const acceptable = (i: number, m: Move): Point[] | null => {
    const c = courses[i];
    const s = sampled[i];
    // No point may move more than the cap.
    for (let k = 0; k < s.u.length; k += 4) {
      const d = shiftAt(m, s.u[k]);
      if (Math.hypot(d.x, d.y) > MAX_NUDGE + 0.5) return null;
    }
    const pts = s.pts.map((p, k) => {
      const d = shiftAt(m, s.u[k]);
      return { x: p.x + d.x, y: p.y + d.y };
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
    for (const b of solid) {
      if (b.id === c.s || b.id === c.t) continue;
      if (b.x > x1 || b.x + b.w < x0 || b.y > y1 || b.y + b.h < y0) continue;
      if (pts.some((p, k) => k % 2 === 0 && insideOval(p, b))) return null;
    }
    const sm = smooth(pts);
    if (sm.wiggles || sm.hooks || sm.changes > ownChanges[i] + 1) return null;
    return pts;
  };

  // A′: spread crowded ends.
  const shifts = endShifts(courses, sampled, boxes);
  if (shifts.size) {
    const grid = new Grid([...current, ...fixed], NEAR * 2);
    courses.forEach((_, i) => {
      const d0 = shifts.get(`${i}|s`), d1 = shifts.get(`${i}|t`);
      if (!d0 && !d1) return;
      const before = touching(current[i], i, grid);
      // #597: both ends spread, then either alone, scored by the routing
      // order. An end left crowded is overlap (its line stays on the others
      // at the node), so both ends win when that passes.
      const got = bestRoute(
        [
          { m: { ...NO_MOVE, d0: d0 ?? NO_MOVE.d0, d1: d1 ?? NO_MOVE.d1 }, crowded: 0 },
          ...(d0 && d1 ? [{ m: { ...NO_MOVE, d0 }, crowded: 1 }, { m: { ...NO_MOVE, d1 }, crowded: 1 }] : []),
        ].map((c) => ({ ...c, pts: null as Point[] | null })),
        (c) => {
          const pts = (c.pts = acceptable(i, c.m));
          if (!pts || touching(pts, i, grid) > before) return null;
          return { hidden: 0, overlap: c.crowded, length: lengthOf(pts), controlPoints: courses[i].pieces.length - 1 };
        },
        (sc) => sc.overlap === 0,
      );
      if (got) {
        moves[i] = got.best.m;
        current[i] = got.best.pts!;
      }
    });
  }

  // C′: bow whole lines apart where they run together. Each line takes a
  // lane among the lines it runs along, an offset across them within
  // ±MAX_NUDGE, in the order they lie across, and is bowed out to it by one
  // hump that peaks where it runs along them. A move that breaks a rule, or
  // doesn't leave the line touching less, is halved, then dropped.
  for (let round = 0; round < ROUNDS; round++) {
    let all = [...current, ...fixed];
    let grid = new Grid(all, NEAR * 2);
    const tangent = (pts: Point[], k: number) => {
      const a = pts[Math.max(0, k - 3)], b = pts[Math.min(pts.length - 1, k + 3)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    };
    let changed = false;
    courses.forEach((_, i) => {
      const pts = current[i];
      // Where this line runs along each other line: its samples there, the
      // other's nearest samples, and the mean direction (oriented rightward,
      // or down, so lines running either way agree).
      type Run = { ks: number[]; ok: number[] };
      const runs = new Map<number, Run>();
      let tx = 0, ty = 0;
      // Near its ends a line joins the fan at its node: the ends' spread
      // deals with that, and the bow is small there anyway.
      const L = sampled[i].u.length > 1 ? END_ZONE / Math.max(1, arcLength(sampled[i].pts)) : 0;
      for (let k = 0; k < pts.length; k += 2) {
        if (sampled[i].u[k] < L || sampled[i].u[k] > 1 - L) continue;
        const best = new Map<number, { d: number; k: number }>();
        grid.near(pts[k], i, NEAR, (e, kk, d) => {
          if (d < (best.get(e)?.d ?? Infinity)) best.set(e, { d, k: kk });
        });
        if (!best.size) continue;
        const ti = tangent(pts, k);
        for (const [j, q] of best) {
          const tj = tangent(all[j], q.k);
          if (Math.abs(ti.x * tj.x + ti.y * tj.y) < COS30) continue;
          const rec = runs.get(j) ?? runs.set(j, { ks: [], ok: [] }).get(j)!;
          rec.ks.push(k);
          rec.ok.push(q.k);
          const sgn = ti.x > 1e-9 || (Math.abs(ti.x) <= 1e-9 && ti.y > 0) ? 1 : -1;
          tx += sgn * ti.x;
          ty += sgn * ti.y;
        }
      }
      // Samples are about 3 units apart, every other one looked at.
      for (const [j, rec] of runs) if (rec.ks.length * 6 < MIN_RUN) runs.delete(j);
      if (!runs.size) return;
      const tl = Math.hypot(tx, ty) || 1;
      // One fixed direction for the whole bow, across the lines here: a
      // local normal swings at a bend and would kink the line.
      const across = { x: -ty / tl, y: tx / tl };
      const lat = (p: Point) => p.x * across.x + p.y * across.y;
      // This line's place across, and each other line's, where they run together.
      const places: { j: number; lateral: number }[] = [];
      let own = 0, ownN = 0, u = 0;
      for (const [j, rec] of runs) {
        let theirs = 0;
        rec.ks.forEach((k, n) => {
          own += lat(pts[k]);
          ownN++;
          u += sampled[i].u[k];
          theirs += lat(all[j][rec.ok[n]]);
        });
        places.push({ j, lateral: theirs / rec.ks.length });
      }
      places.push({ j: i, lateral: own / ownN });
      // Ties (lines on top of each other) by order, the same from either line.
      // A fixed line holds its place: lines lie either side of it.
      places.sort((a, b) => a.lateral - b.lateral || (a.j < b.j ? -1 : 1));
      const k = places.length;
      const rank = places.findIndex((p) => p.j === i);
      // Lanes at least LANE_MIN apart, so neighbours read as two lines;
      // with too many to fit, the outer ones share the outermost lanes.
      const gap = Math.max(LANE_MIN, Math.min(BOW_GAP / 2, (2 * MAX_NUDGE) / (k - 1)));
      let lane = Math.max(-MAX_NUDGE, Math.min(MAX_NUDGE, (rank - (k - 1) / 2) * gap));
      if (Math.abs(lane) < 0.5) return; // the middle lane stays where it is
      const peak = Math.max(0.2, Math.min(0.8, u / ownN));
      const before = touching(pts, i, grid);
      if (!before) return;
      // #597: the full lane, half and a quarter of it, as the router bows
      // a line into its lane: of those that leave the line touching less,
      // scored by the routing order, where the share of the lane given up
      // is overlap (the lane is what keeps the lines readably apart). So
      // the fullest that passes wins.
      const tries: { m: Move; frac: number; pts: Point[] | null }[] = [];
      for (let t = 0, f = 1; t < 3; t++, lane /= 2, f /= 2) {
        tries.push({ m: { ...moves[i], bow: lane, normal: across, peak }, frac: f, pts: null });
      }
      const got = bestRoute(
        tries,
        (c) => {
          const moved = (c.pts = acceptable(i, c.m));
          if (!moved || touching(moved, i, grid) >= before) return null;
          const length = lengthOf(moved);
          return { hidden: 0, overlap: (1 - c.frac) * length, length, controlPoints: courses[i].pieces.length - 1 };
        },
        (sc) => sc.overlap === 0,
      );
      if (got) {
        moves[i] = got.best.m;
        current[i] = got.best.pts!;
        changed = true;
        all = [...current, ...fixed];
        grid = new Grid(all, NEAR * 2);
      }
    });
    if (!changed) break;
  }

  const moved = new Map<string, Cubic[]>();
  courses.forEach((c, i) => {
    if (moves[i] === NO_MOVE) return;
    moved.set(c.id, movePieces(c.pieces, sampled[i].pieceU, moves[i]));
  });
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { moved, ms: t1 - t0 };
}
