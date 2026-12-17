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
 * still drawn as show_graph's own pieces, displaced, with no new corners.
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
  /** The line's length. */
  length: number;
  /** How many samples each piece has, evenly spaced in its t. */
  counts: number[];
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
  const counts: number[] = [];
  for (const c of pieces) {
    const est = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) +
      Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
    const n = Math.max(2, Math.ceil(est / 3));
    counts.push(n);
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
    length: L,
    counts,
    pieceU: pieces.map((_, i) => [ends[i] / L, ends[i + 1] / L] as [number, number]),
  };
}

const samples = new WeakMap<Cubic[], Sampled>();
/** `sample`, remembered for these very pieces: the passes look at the same courses many times. Not to be changed by the caller. */
export function sampleOnce(pieces: Cubic[]): Sampled {
  let got = samples.get(pieces);
  if (!got) samples.set(pieces, (got = sample(pieces)));
  return got;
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
 * The pieces moved by `shiftOf`, a smooth shift given at each share of the
 * line. Each piece's ends move as the shift says, and its two handles by the
 * shift at their end plus its slope there, times the handle's own length. So
 * a joint that was smooth stays smooth, however uneven the pieces: moving
 * the handles by thirds of the piece instead turned a short handle on a long
 * piece, a corner of up to 68 degrees (EGO's COMBINED SCORES, #771).
 */
export function shiftPieces(pieces: Cubic[], pieceU: [number, number][], length: number, shiftOf: (u: number) => Point): Cubic[] {
  const SMALL = 1e-4;
  const slope = (u: number): Point => {
    const [a, b] = [Math.max(0, u - SMALL), Math.min(1, u + SMALL)];
    const [p, q] = [shiftOf(a), shiftOf(b)];
    return { x: (q.x - p.x) / (b - a), y: (q.y - p.y) / (b - a) };
  };
  return pieces.map(([p0, p1, p2, p3], i): Cubic => {
    const [ua, ub] = pieceU[i];
    const [d0, d1] = [shiftOf(ua), shiftOf(ub)];
    const [s0, s1] = [slope(ua), slope(ub)];
    const h0 = Math.hypot(p1.x - p0.x, p1.y - p0.y) / (length || 1);
    const h1 = Math.hypot(p3.x - p2.x, p3.y - p2.y) / (length || 1);
    return [
      { x: p0.x + d0.x, y: p0.y + d0.y },
      { x: p1.x + d0.x + s0.x * h0, y: p1.y + d0.y + s0.y * h0 },
      { x: p2.x + d1.x - s1.x * h1, y: p2.y + d1.y - s1.y * h1 },
      { x: p3.x + d1.x, y: p3.y + d1.y },
    ];
  });
}

/** Split one Bézier piece at `t` (de Casteljau). */
export function splitPiece([p0, p1, p2, p3]: Cubic, t: number): [Cubic, Cubic] {
  const l = (a: Point, b: Point) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const a = l(p0, p1), b = l(p1, p2), c = l(p2, p3), d = l(a, b), e = l(b, c), f = l(d, e);
  return [[p0, a, d, f], [f, e, c, p3]];
}

/** A joint this near (as a share of the line) to where one is wanted will do. */
const KNOT_NEAR = 0.04;

/**
 * The same curve with a joint at each of `knots` (shares of the line), unless
 * one is there already: where a hump starts, peaks or stops, so a few of
 * show_graph's own pieces can follow it (#771).
 */
export function splitAt(pieces: Cubic[], knots: number[]): Cubic[] {
  let out = pieces;
  for (const knot of knots) {
    const { u, pieceU } = sample(out);
    const i = pieceU.findIndex(([a, b]) => knot > a + KNOT_NEAR && knot < b - KNOT_NEAR);
    if (i < 0) continue;
    // The samples are evenly spaced in t along a piece: find the knot's t.
    const first = u.findIndex((v) => v >= pieceU[i][0] - 1e-9);
    const last = u.findIndex((v) => v >= pieceU[i][1] - 1e-9);
    const k = u.findIndex((v) => v >= knot);
    const share = (knot - u[k - 1]) / (u[k] - u[k - 1] || 1);
    const t = (k - 1 + share - first) / (last - first);
    out = [...out.slice(0, i), ...splitPiece(out[i], t), ...out.slice(i + 1)];
  }
  return out;
}

/** How far (units) the moved pieces may be from the move asked for before one is split at the bow's peak. */
const FOLLOWS = 1;

/**
 * The pieces moved by a course's move: show_graph's own, or, where they are
 * too long to follow the bow within FOLLOWS, with one more joint at its peak.
 */
export function movePieces(pieces: Cubic[], m: Move): Cubic[] {
  const from = sample(pieces);
  const moved = shiftPieces(pieces, from.pieceU, from.length, (u) => shiftAt(m, u));
  if (!m.bow) return moved;
  let k = 0, off = 0;
  for (let i = 0; i < pieces.length; i++) {
    const n = from.counts[i];
    for (let q = 1; q <= n; q++) {
      k++;
      const at = bez(moved[i], q / n), d = shiftAt(m, from.u[k]);
      off = Math.max(off, Math.hypot(at.x - from.pts[k].x - d.x, at.y - from.pts[k].y - d.y));
    }
  }
  if (off <= FOLLOWS) return moved;
  const split = splitAt(pieces, [m.peak]);
  const { pieceU, length } = sample(split);
  return shiftPieces(split, pieceU, length, (u) => shiftAt(m, u));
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
  /** Each cell's samples, as line and sample number in turn, in that order. */
  private cells = new Map<number, number[]>();
  private lines: Point[][];
  constructor(lines: Point[][], private cell: number) {
    this.lines = [...lines];
    this.lines.forEach((pts, e) => {
      for (let k = 0; k < pts.length; k++) {
        const key = this.keyOf(pts[k]);
        const list = this.cells.get(key);
        if (list) list.push(e, k);
        else this.cells.set(key, [e, k]);
      }
    });
  }
  /** How many lines it holds. */
  get size() {
    return this.lines.length;
  }
  private key(gx: number, gy: number) {
    return (gx + 50000) * 100000 + (gy + 50000);
  }
  private keyOf(p: Point) {
    return this.key(Math.floor(p.x / this.cell), Math.floor(p.y / this.cell));
  }
  /** Line `e` now runs through `pts`: the same grid as one made afresh, for the cost of one line. */
  move(e: number, pts: Point[]) {
    for (const key of new Set(this.lines[e].map((p) => this.keyOf(p)))) {
      const list = this.cells.get(key)!;
      const rest: number[] = [];
      for (let q = 0; q < list.length; q += 2) if (list[q] !== e) rest.push(list[q], list[q + 1]);
      this.cells.set(key, rest);
    }
    this.lines[e] = pts;
    const mine = new Map<number, number[]>();
    pts.forEach((p, k) => {
      const key = this.keyOf(p);
      const list = mine.get(key);
      if (list) list.push(e, k);
      else mine.set(key, [e, k]);
    });
    for (const [key, add] of mine) {
      const list = this.cells.get(key) ?? [];
      let at = 0;
      while (at < list.length && list[at] < e) at += 2;
      this.cells.set(key, [...list.slice(0, at), ...add, ...list.slice(at)]);
    }
  }
  /** The other lines' samples within `r` of `p`. */
  near(p: Point, self: number, r: number, visit: (e: number, k: number, d: number) => void) {
    // Only the cells within reach: one or two of them, mostly.
    const gx1 = Math.floor((p.x + r) / this.cell), gy1 = Math.floor((p.y + r) / this.cell);
    for (let gx = Math.floor((p.x - r) / this.cell); gx <= gx1; gx++) {
      for (let gy = Math.floor((p.y - r) / this.cell); gy <= gy1; gy++) {
        const list = this.cells.get(this.key(gx, gy));
        if (!list) continue;
        for (let q = 0; q < list.length; q += 2) {
          const e = list[q];
          if (e === self) continue;
          const o = this.lines[e][list[q + 1]];
          const x = p.x - o.x, y = p.y - o.y;
          if (x > r || x < -r || y > r || y < -r) continue;
          const d = Math.sqrt(x * x + y * y);
          if (d <= r) visit(e, list[q + 1], d);
        }
      }
    }
  }
  /** Whether any other line comes within `r` of `p`. */
  any(p: Point, self: number, r: number): boolean {
    // Only the cells within reach: one or two of them, mostly.
    const gx1 = Math.floor((p.x + r) / this.cell), gy1 = Math.floor((p.y + r) / this.cell);
    for (let gx = Math.floor((p.x - r) / this.cell); gx <= gx1; gx++) {
      for (let gy = Math.floor((p.y - r) / this.cell); gy <= gy1; gy++) {
        const list = this.cells.get(this.key(gx, gy));
        if (!list) continue;
        for (let q = 0; q < list.length; q += 2) {
          if (list[q] === self) continue;
          const o = this.lines[list[q]][list[q + 1]];
          const x = p.x - o.x, y = p.y - o.y;
          if (x * x + y * y <= r * r) return true;
        }
      }
    }
    return false;
  }
}

/** Running along one other line for more than this many samples (over 30 units) puts the one on the other. */
const ON_RUN = 10;

/**
 * What `pts` runs on: how many of its samples are within TOUCH of another
 * line (`touching`), and how many other lines it is that near for more than
 * ON_RUN samples (`under`).
 */
function runsOn(pts: Point[], self: number, grid: Grid): { touching: number; under: number } {
  const n = new Int32Array(grid.size), at = new Int32Array(grid.size).fill(-1);
  let touching = 0, last = -1, k = 0;
  const visit = (e: number) => {
    if (last !== k) { last = k; touching++; }
    if (at[e] !== k) { at[e] = k; n[e]++; }
  };
  for (; k < pts.length; k++) grid.near(pts[k], self, TOUCH, visit);
  let under = 0;
  for (const c of n) if (c > ON_RUN) under++;
  return { touching, under };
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
  const sampled = courses.map((c) => sampleOnce(c.pieces));
  // show_graph's own changes of direction, the most each line may have plus one.
  const smooth = (pts: Point[]) => smoothness(resample(pts, 2), { step: 2 });
  const ownChanges = sampled.map((s) => smooth(s.pts).changes);
  const moves: Move[] = courses.map(() => NO_MOVE);
  const current = sampled.map((s) => s.pts);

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

  // One grid for all the steps below, each moved line moved in it.
  const all = [...current, ...fixed];
  const grid = new Grid(all, NEAR * 2);
  const gridHas = (i: number) => {
    if (all[i] === current[i]) return;
    all[i] = current[i];
    grid.move(i, current[i]);
  };

  // A′: spread crowded ends.
  const shifts = endShifts(courses, sampled, boxes);
  if (shifts.size) {
    // Each against the lines as they were; the grid follows once all are done.
    courses.forEach((_, i) => {
      const d0 = shifts.get(`${i}|s`), d1 = shifts.get(`${i}|t`);
      if (!d0 && !d1) return;
      const before = runsOn(current[i], i, grid);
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
          if (!pts) return null;
          const now = runsOn(pts, i, grid);
          if (now.touching > before.touching || now.under > before.under) return null;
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

  courses.forEach((_, i) => gridHas(i));

  // C′: bow whole lines apart where they run together. Each line takes a
  // lane among the lines it runs along, an offset across them within
  // ±MAX_NUDGE, in the order they lie across, and is bowed out to it by one
  // hump that peaks where it runs along them. A move that breaks a rule, or
  // doesn't leave the line touching less, is halved, then dropped.
  for (let round = 0; round < ROUNDS; round++) {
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
      const before = runsOn(pts, i, grid);
      if (!before.touching) return;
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
          if (!moved) return null;
          const now = runsOn(moved, i, grid);
          if (now.touching >= before.touching || now.under > before.under) return null;
          const length = lengthOf(moved);
          return { hidden: 0, overlap: (1 - c.frac) * length, length, controlPoints: courses[i].pieces.length - 1 };
        },
        (sc) => sc.overlap === 0,
      );
      if (got) {
        moves[i] = got.best.m;
        current[i] = got.best.pts!;
        changed = true;
        gridHas(i);
      }
    });
    if (!changed) break;
  }

  // Two ends still on one point of a node (#771): slide one of them along the
  // outline, the least that parts them. The spread above moves every end in a
  // crowd at once, each by at most END_NUDGE, so two that swap places can
  // land together.
  const endOf = (pts: Point[], start: boolean) => (start ? pts[0] : pts[pts.length - 1]);
  const endsAt = new Map<string, { i: number; start: boolean }[]>();
  courses.forEach((c, i) => {
    for (const start of [true, false]) {
      const id = start ? c.s : c.t;
      (endsAt.get(id) ?? endsAt.set(id, []).get(id)!).push({ i, start });
    }
  });
  for (const [id, ends] of endsAt) {
    const box = boxes.get(id);
    if (!box || ends.length < 2) continue;
    const sharing = (e: { i: number; start: boolean }, p: Point) =>
      ends.filter((o) => {
        if (o === e) return false;
        const q = endOf(current[o.i], o.start);
        return Math.hypot(q.x - p.x, q.y - p.y) < TOUCH + 0.5;
      }).length;
    for (const e of ends) {
      const here = endOf(current[e.i], e.start);
      const shared = sharing(e, here);
      if (!shared) continue;
      const own = endOf(sampled[e.i].pts, e.start);
      const { side, u } = sideOf(box, here);
      const half = (side === "top" || side === "bottom" ? box.w : box.h) / 2 || 1;
      const before = runsOn(current[e.i], e.i, grid);
      let best: { m: Move; pts: Point[]; shared: number; by: number } | null = null;
      for (const by of [3, -3, 6, -6, 9, -9, 12, -12]) {
        const to = onSide(box, side, Math.max(-0.95, Math.min(0.95, u + by / half)));
        const d = { x: to.x - own.x, y: to.y - own.y };
        const left = sharing(e, to);
        if (Math.hypot(d.x, d.y) > MAX_NUDGE || left >= (best?.shared ?? shared)) continue;
        const m = e.start ? { ...moves[e.i], d0: d } : { ...moves[e.i], d1: d };
        const pts = acceptable(e.i, m);
        if (!pts) continue;
        const now = runsOn(pts, e.i, grid);
        if (now.touching > before.touching || now.under > before.under) continue;
        best = { m, pts, shared: left, by };
        if (!left) break;
      }
      if (!best) continue;
      moves[e.i] = best.m;
      current[e.i] = best.pts;
      gridHas(e.i);
    }
  }

  const moved = new Map<string, Cubic[]>();
  courses.forEach((c, i) => {
    if (moves[i] === NO_MOVE) return;
    moved.set(c.id, movePieces(c.pieces, moves[i]));
  });
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { moved, ms: t1 - t0 };
}
