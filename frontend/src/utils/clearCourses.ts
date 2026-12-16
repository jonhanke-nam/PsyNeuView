/**
 * Keep show_graph's courses a clear gap from nodes they don't connect (#525),
 * for the Like show_graph layout.
 *
 * PsyNeuView draws its nodes a little larger than show_graph's ovals (text at
 * the app's size), so show_graph's courses, scaled to the canvas, can graze or
 * clip an outline they only just missed in show_graph's picture (Cohen &
 * Huston's horse race: WORDS HIDDEN → TASK along the top of COLORS_INPUT).
 * Design principle 3: a line never passes closer than the gap (Settings ▸
 * Appearance ▸ Gap between lines and other nodes) to a node it doesn't join.
 *
 * Runs after the #389 separation (separateCourses.ts), once per layout, never
 * while a node is dragged. For each course that comes within the gap of a node:
 *
 *   1. **Bow** it away by one smooth hump, as the separation does: zero at both
 *      ends, peaking where the line comes closest, in one fixed direction (the
 *      line's normal there, away from the node). Its height is just enough to
 *      clear every close point on that side, and no more than the gap plus the
 *      separation's budget (MAX_NUDGE). A line running beside it, that the bow would put it
 *      on, is bowed the same way by the same height, so the two keep apart.
 *   2. If no such bow clears it, **reroute** the line around the node with the
 *      router (edgeRouter.ts), keeping the gap (halved, as #517 does, where
 *      nodes stand closer than twice the gap), drawn as one smooth spline.
 *
 * Either is kept only if it leaves the line clear of every node it doesn't
 * join, with no wiggles or hooks (#416; a bow also changes direction at most
 * once more than show_graph's course), and running along no other line for
 * longer than before (lines on lines, as the nothing-hidden score counts them:
 * within 5 units for more than 30). Otherwise the line stays as it was.
 *
 * #597: the moves that pass are compared by the routing order
 * (utils/routeScore.ts): nothing hidden, then staying on show_graph's course
 * (how far the line strays beyond the separation's MAX_NUDGE; a reroute
 * always strays, as it replaces show_graph's course with the router's), then
 * least overlap, shortest and fewest control points. Before #597 the full
 * bow was kept whenever it passed, then a shorter one, then the reroute; now
 * a shorter bow that overlaps less or is shorter wins, and the reroute is
 * tried only when no bow keeps to show_graph's course.
 */
import { resample, smoothness } from "./curveSmoothness";
import { capHandle, HANDLE_REACH, oneWay, SOFT_TENSION } from "./curveHandles";
import { routeWaypoints, type Rect } from "./edgeRouter";
import { boundaryDir } from "./nodeShape";
import { bestRoute, lengthOf, type RouteScore } from "./routeScore";
import {
  Grid,
  MAX_NUDGE,
  sample,
  sampleOnce,
  shiftPieces,
  splitAt,
  splitPiece,
  type Cubic,
  type SolidBox,
} from "./separateCourses";

interface Point {
  x: number;
  y: number;
}

export interface ClearIn {
  id: string;
  /** The course as it stands (after any separation). */
  pieces: Cubic[];
  /** show_graph's own course, before any move: its turns are the smoothness reference. */
  original: Cubic[];
  /** The nodes at its two ends. */
  s: string;
  t: string;
}

export interface Clearance {
  /** The courses moved off a node, by id, and how. */
  moved: Map<string, { pieces: Cubic[]; how: "bowed" | "rerouted" }>;
  /** Courses still within the gap of a node (none expected; for the record). */
  left: string[];
  ms: number;
}

/** Points this much inside the gap still count as clear (sampling and rounding). */
const SLACK = 0.25;
/** Courses are moved this much beyond the gap, so the line as drawn, read back off the screen, still keeps it. */
const MARGIN = 1;
/** How finely an outline is drawn for measuring. */
const OUTLINE_POINTS = 36;
/** The touching distance, as the separation uses it, and a grid cell just big enough to find it. */
const GRID_CELL = 10;
const TOUCH = 5;
/** Samples are points 3 units apart: two lines a hair over TOUCH apart by their samples can be under it as drawn. */
const APART = 0.5;
/** Samples (about 3 units apart) within TOUCH of another line that make a run along it: over 30 units. */
const RUN = 10;
/** A neighbour's samples this near the bowed line (in x + y) are lifted with it. */
const BESIDE = 16;
/** Lines lifted together are kept this far apart, unless they were nearer: closer lines are taken to run together, as the separation takes them (#771). */
const LANES = 9;
/** How many lines deep a bow may lift its neighbours, each off the next. */
const LIFT_ROUNDS = 3;
/** How close to an end a course's closest point may be before only a reroute can clear it. */
const END_U = 0.06;

interface Outline {
  box: SolidBox;
  polys: Point[][];
  cx: number;
  cy: number;
}

/**
 * A node's outline as drawn: its oval, and its shape's outline where that
 * differs (the union is kept clear). A diamond (a projection that learns,
 * learning shown) lies inside its box's oval, which isn't drawn: it is its
 * own outline alone, so a line may pass close by its long, thin tips as it
 * passes close by any outline, never through them (#572).
 */
export function outlineOf(b: SolidBox): Outline {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = b.w / 2, c = b.h / 2;
  const oval: Point[] = [];
  const shaped: Point[] = [];
  const shape = b.shape ?? "oval";
  const plain = shape === "oval" || shape === "circle" || shape === "doublecircle";
  for (let k = 0; k < OUTLINE_POINTS; k++) {
    const th = (2 * Math.PI * k) / OUTLINE_POINTS;
    const dx = Math.cos(th), dy = Math.sin(th);
    oval.push({ x: cx + a * dx, y: cy + c * dy });
    if (!plain) {
      const [nx, ny] = boundaryDir(shape, dx, dy);
      shaped.push({ x: cx + a * nx, y: cy + c * ny });
    }
  }
  return { box: b, polys: plain ? [oval] : shape === "diamond" ? [shaped] : [oval, shaped], cx, cy };
}

function inside(p: Point, poly: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function segDist(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * How far `p` is from the node's outline: 0 inside it, and `Infinity` when
 * plainly further than `within`.
 */
export function gapTo(p: Point, o: Outline, within: number): number {
  const b = o.box;
  if (p.x < b.x - within || p.x > b.x + b.w + within || p.y < b.y - within || p.y > b.y + b.h + within) return Infinity;
  // Quick reject: everything within `within` of the oval lies inside the
  // oval scaled by 1 + within / (its shorter half-axis). Shaped outlines lie
  // within the box, whose corners this also covers once scaled by √2.
  const a = b.w / 2, c = b.h / 2;
  if (a > 0 && c > 0) {
    const k = (o.polys.length > 1 ? Math.SQRT2 : 1) * (1 + within / Math.min(a, c));
    if (((p.x - o.cx) / (a * k)) ** 2 + ((p.y - o.cy) / (c * k)) ** 2 > 1) return Infinity;
  }
  let best = Infinity;
  for (const poly of o.polys) {
    if (inside(p, poly)) return 0;
    for (let i = 0; i < poly.length; i++) best = Math.min(best, segDist(p, poly[i], poly[(i + 1) % poly.length]));
  }
  return best;
}

/** For each node a line comes within `gap` of (other than its ends): the samples that do, and the closest. */
function closeTo(pts: Point[], outlines: Outline[], ends: [string, string], gap: number) {
  const out: { o: Outline; ks: number[]; least: number; at: number }[] = [];
  if (gap <= 0) return out;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  for (const o of outlines) {
    const b = o.box;
    if (b.id === ends[0] || b.id === ends[1]) continue;
    if (b.x - gap > x1 || b.x + b.w + gap < x0 || b.y - gap > y1 || b.y + b.h + gap < y0) continue;
    const ks: number[] = [];
    let least = Infinity, at = -1;
    pts.forEach((p, k) => {
      const d = gapTo(p, o, gap);
      if (d < gap - SLACK) {
        ks.push(k);
        if (d < least) { least = d; at = k; }
      }
    });
    if (ks.length) out.push({ o, ks, least, at });
  }
  return out;
}

/** How far along `n` the point must move to stand `gap` clear of the node, or Infinity within `max`. */
function exitAlong(p: Point, n: Point, o: Outline, gap: number, max: number): number {
  const clear = (t: number) => gapTo({ x: p.x + n.x * t, y: p.y + n.y * t }, o, gap + 1) >= gap + 0.5;
  if (clear(0)) return 0;
  let lo = 0, hi = -1;
  for (let t = 2; t <= max + 2; t += 2) {
    if (clear(t)) { hi = t; break; }
    lo = t;
  }
  if (hi < 0) return Infinity;
  for (let k = 0; k < 5; k++) {
    const mid = (lo + hi) / 2;
    if (clear(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** A smooth spline through the points as Bézier pieces (Catmull-Rom, handles capped as the router caps them, #416). */
export function splinePieces(path: Point[]): Cubic[] {
  if (path.length < 2) return [];
  if (path.length === 2) {
    const [a, b] = path;
    const at = (f: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
    return [[a, at(1 / 3), at(2 / 3), b]];
  }
  const out: Cubic[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[i - 1] ?? path[i], p1 = path[i], p2 = path[i + 1], p3 = path[i + 2] ?? p2;
    const cap = Math.hypot(p2.x - p1.x, p2.y - p1.y) * HANDLE_REACH;
    const t = SOFT_TENSION;
    const o = capHandle({ x: ((p2.x - p0.x) / 6) * t, y: ((p2.y - p0.y) / 6) * t }, cap);
    const n = capHandle({ x: (-(p3.x - p1.x) / 6) * t, y: (-(p3.y - p1.y) / 6) * t }, cap);
    const [c1, c2] = oneWay(p1, { x: p1.x + o.x, y: p1.y + o.y }, { x: p2.x + n.x, y: p2.y + n.y }, p2);
    out.push([p1, c1, c2, p2]);
  }
  return out;
}

/** The longest piece of a bow that few pieces can't follow closely enough: short pieces follow the hump closely when their control points move. */
const PIECE_MAX = 30;

/** The same curve in pieces no longer than about PIECE_MAX. */
export function subdivide(pieces: Cubic[], most = PIECE_MAX): Cubic[] {
  const out: Cubic[] = [];
  for (const c of pieces) {
    const est = Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) + Math.hypot(c[2].x - c[1].x, c[2].y - c[1].y) +
      Math.hypot(c[3].x - c[2].x, c[3].y - c[2].y);
    let rest = c;
    for (let n = Math.max(1, Math.ceil(est / most)); n > 1; n--) {
      const [head, tail] = splitPiece(rest, 1 / n);
      out.push(head);
      rest = tail;
    }
    out.push(rest);
  }
  return out;
}

/**
 * One hump on [lo, hi] of a line, 1 at `peak`: a quarter sine where it meets
 * the line's own end (lo 0 or hi 1, as the #389 hump), and easing in with
 * no corner (sine squared) where it starts or stops partway along.
 */
export function bump(u: number, peak: number, lo = 0, hi = 1): number {
  if (u <= lo || u >= hi) return 0;
  const q = Math.PI / 2;
  if (u <= peak) {
    const t = (u - lo) / (peak - lo);
    return lo === 0 ? Math.sin(q * t) : Math.sin(q * t) ** 2;
  }
  const t = (hi - u) / (hi - peak);
  return hi === 1 ? Math.sin(q * t) : Math.sin(q * t) ** 2;
}

/** Shorter humps to try, from the end nearer the closest point. */
function shortSpans(at: number): [number, number][] {
  const near = at < 0.5;
  const d = near ? at : 1 - at;
  return [2.5, 1.8].map((f) => (near ? [0, Math.min(0.95, d * f)] : [Math.max(0.05, 1 - d * f), 1]) as [number, number]);
}

const changesOf = (pts: Point[]) => smoothness(resample(pts, 2), { step: 2 });

/**
 * Move each course that comes within `setting` of a node it doesn't join off
 * it (see the top of this file). `solid` are the nodes (not frames).
 * Self-loops aren't counted: the canvas places each loop clear of the lines
 * as they are finally drawn (#464), and keeps it the gap from other nodes.
 */
export function clearCourses(input: ClearIn[], solid: SolidBox[], setting: number): Clearance {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const moved: Clearance["moved"] = new Map();
  const left: string[] = [];
  const courses = [...input].filter((c) => c.pieces.length).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (setting <= 0 || !courses.length) return { moved, left, ms: 0 };
  const gap = setting + MARGIN;
  const outlines = solid.map(outlineOf);
  const sampled = courses.map((c) => sampleOnce(c.pieces));
  const current = sampled.map((s) => s.pts);
  let grid: Grid | null = null;
  const gridNow = () => (grid ??= new Grid(current, GRID_CELL));

  const curPieces = courses.map((c) => c.pieces);
  const ownChanges: (number | undefined)[] = [];
  const ownOf = (j: number) => (ownChanges[j] ??= changesOf(sampleOnce(courses[j].original).pts).changes);
  // What a line is moved to keep: the gap and a unit (MARGIN), or, where
  // that can't be had without crowding other lines, the gap itself.
  let want = gap;
  const closeLenOf = (j: number, ps: Point[]) => closeTo(ps, outlines, [courses[j].s, courses[j].t], want).reduce((n, v) => n + v.ks.length, 0);
  /** Course j's pieces moved `height` along `n`, times `shape` (0..1) at each share of the line. */
  const bowOf = (j: number, n: Point, height: number, shape: (u: number) => number, knots: number[], fine = false) => {
    const own = splitAt(curPieces[j], knots);
    const parts = fine ? subdivide(own) : own;
    const { pieceU, length } = sample(parts);
    const pieces = shiftPieces(parts, pieceU, length, (u) => {
      const h = height * shape(u);
      return { x: n.x * h, y: n.y * h };
    });
    return { pieces, pts: sample(pieces).pts };
  };
  const smoothEnough = (j: number, ps: Point[]) => {
    const sm = changesOf(ps);
    return !sm.wiggles && !sm.hooks && sm.changes <= ownOf(j) + 1;
  };
  /** How much `pts` touches each other line: its samples within TOUCH of it, every other sample counted. */
  const count = new Int32Array(courses.length);
  const seen = new Int32Array(courses.length);
  const touches = (pts: Point[], self: number, g: Grid) => {
    count.fill(0);
    seen.fill(-1);
    let k = 0;
    const visit = (e: number) => {
      if (seen[e] === k) return;
      seen[e] = k;
      count[e]++;
    };
    for (; k < pts.length; k += 2) g.near(pts[k], self, TOUCH + APART, visit);
    const out = new Map<number, number>();
    count.forEach((n, e) => { if (n) out.set(e, n); });
    return out;
  };
  /**
   * The lines a move puts this one on: a new run along one (over RUN
   * samples), or a longer run along one it already ran on. A crossing that
   * shifts by a sample doesn't count, so lines on lines never go up.
   */
  const worse = (was: Map<number, number>, now: Map<number, number>) =>
    [...now].filter(([e, n]) => n > Math.max((was.get(e) ?? 0) + 1, RUN / 2)).map(([e]) => e);
  const record = (j: number, got: { pieces: Cubic[]; pts: Point[] }, how: "bowed" | "rerouted") => {
    moved.set(courses[j].id, { pieces: got.pieces, how });
    curPieces[j] = got.pieces;
    current[j] = got.pts;
    grid?.move(j, got.pts);
    touched = new Map();
  };

  /** How much of line `ps` (in samples) is within LANES of line `qs`. */
  const beside = (ps: Point[], qs: Point[]) => {
    let n = 0;
    for (const p of ps) {
      for (const q of qs) {
        const x = p.x - q.x, y = p.y - q.y;
        if (x * x + y * y < LANES * LANES) { n++; break; }
      }
    }
    return n;
  };
  /** For each point of `qs`, the nearest of `ps` (by x + y, every other one), kept while the two lines stay where they are. */
  const nearest = new WeakMap<Point[], WeakMap<Point[], { at: number; d: number }[]>>();
  const nearestOn = (qs: Point[], ps: Point[]) => {
    const known = nearest.get(qs) ?? nearest.set(qs, new WeakMap()).get(qs)!;
    let got = known.get(ps);
    if (!got) {
      got = qs.map((q) => {
        let d = Infinity, at = -1;
        for (let m = 0; m < ps.length; m += 2) {
          const dd = Math.abs(ps[m].x - q.x) + Math.abs(ps[m].y - q.y);
          if (dd < d) { d = dd; at = m; }
        }
        return { at, d };
      });
      known.set(ps, got);
    }
    return got;
  };
  /** What each line touches as it stands, until one moves. */
  let touched = new Map<number, Map<number, number>>();
  const touchesNow = (j: number) => touched.get(j) ?? touched.set(j, touches(current[j], j, gridNow())).get(j)!;
  type Lifted = { j: number; pieces: Cubic[]; pts: Point[] };
  /**
   * Course i bowed to `got` along `n`, its points `pts` (at `u`) each by
   * `rise`: lift the lines it then runs on (`added`) the same way, by at
   * least `share` of what it moves wherever the two run together, then any
   * they run on. Null if that can't be done within the rules.
   */
  const liftWith = (
    i: number, pts: Point[], u: number[], rise: (u: number) => number, got: { pts: Point[] }, n: Point,
    budget: number, share: number, span: number, added: number[],
  ): Lifted[] | null => {
    const others: Lifted[] = [];
    const after = [...current];
    after[i] = got.pts;
    const was = new Map([[i, touchesNow(i)]]);
    let pushed = added.map((j) => ({ j, by: { pts, u, rise } }));
    for (let round = 0; round < LIFT_ROUNDS && pushed.length; round++) {
      const moves = new Map<number, { pts: Point[]; u: number[]; rise: (u: number) => number }>();
      for (const { j, by } of pushed) {
        if (after[j] !== current[j]) return null; // it would have to move twice
        const uj = sampleOnce(curPieces[j]).u;
        let top = { k: -1, d: 0 };
        const lift: { k: number; d: number }[] = [];
        nearestOn(current[j], by.pts).forEach(({ d: best, at }, k) => {
          // At its very ends a line joins its node and can't be lifted.
          if (best > BESIDE || uj[k] < END_U || uj[k] > 1 - END_U) return;
          const d = share * by.rise(by.u[at]);
          lift.push({ k, d });
          if (d > top.d) top = { k, d };
        });
        if (top.k < 0) return null;
        const pj = uj[top.k];
        if (pj < END_U || pj > 1 - END_U) return null;
        // A short hump lifts its neighbour by a short hump too, from the same side.
        const [ljo, lji] = span === 1 ? [0, 1] : shortSpans(pj)[span > 0.3 ? 0 : 1];
        const hj = (uu: number) => (pj <= ljo || pj >= lji ? 0 : bump(uu, pj, ljo, lji));
        let heightJ = 0;
        for (const { k, d } of lift) heightJ = Math.max(heightJ, d / Math.max(1e-6, hj(uj[k])));
        // A place beside this one near an end asks for a very high hump there.
        // Lift it as far as a line may go; what it then touches decides.
        heightJ = Math.min(heightJ, budget);
        const gj = bowOf(j, n, heightJ, hj, [pj]);
        if (closeLenOf(j, gj.pts) > closeLenOf(j, current[j]) || !smoothEnough(j, gj.pts)) return null;
        was.set(j, touchesNow(j));
        others.push({ j, ...gj });
        moves.set(j, { pts: current[j], u: uj, rise: (uu) => heightJ * hj(uu) });
      }
      for (const o of others) after[o.j] = o.pts;
      // Together they may touch other lines no more than before.
      // Only the moved lines need a new grid: the others are in the one there is.
      const lifted = new Grid(after.map((ps, j) => (was.has(j) ? ps : [])), GRID_CELL);
      pushed = [];
      for (const [j, before] of was) {
        const now = touches(after[j], j, gridNow());
        for (const e of was.keys()) now.delete(e);
        for (const [e, k] of touches(after[j], j, lifted)) now.set(e, k);
        for (const e of worse(before, now)) {
          if (after[e] !== current[e]) return null; // two of these, still on each other
          const by = moves.get(j);
          if (!by) return null;
          if (!pushed.some((q) => q.j === e)) pushed.push({ j: e, by });
        }
      }
    }
    if (pushed.length || !others.length) return null;
    if (share < 1) {
      // Lifted by less than the line beside it, so nearer to it: not nearer
      // than lines need to be told apart, unless they were already.
      const group = [i, ...others.map((o) => o.j)];
      for (let a = 0; a < group.length; a++) for (let b = a + 1; b < group.length; b++) {
        const [p, q] = [group[a], group[b]];
        if (beside(after[p], after[q]) > beside(current[p], current[q]) + RUN / 2) return null;
      }
    }
    return others;
  };

  /** Clear course i if it needs it: false if it couldn't be. */
  const clearOne = (c: ClearIn, i: number): boolean => {
    const ends: [string, string] = [c.s, c.t];
    const pts = current[i];
    const close = closeTo(pts, outlines, ends, want);
    if (!close.length) return true;
    const before = close.reduce((n, v) => n + v.ks.length, 0);
    const alongBefore = touchesNow(i);
    const u = moved.has(c.id) ? sampleOnce(curPieces[i]).u : sampled[i].u;

    // 1. One bow, away from the nearest node. Where that would put the line
    //    on another running beside it (two lines along one corridor past the
    //    node), that line is bowed the same way by the same height, so the
    //    two keep their lanes.
    //    If that crowds the lines it passes, a shorter hump is tried, from
    //    the nearer end to a little past the closest point, easing to nothing.
    const tryBow = (lo = 0, hi = 1): { got: { pieces: Cubic[]; pts: Point[] }; with: { j: number; pieces: Cubic[]; pts: Point[] }[] } | null => {
      const worst = close.reduce((a, b) => (b.least < a.least ? b : a));
      const k0 = worst.at;
      const a = pts[Math.max(0, k0 - 3)], b = pts[Math.min(pts.length - 1, k0 + 3)];
      const tl = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      let n = { x: -(b.y - a.y) / tl, y: (b.x - a.x) / tl };
      if (n.x * (pts[k0].x - worst.o.cx) + n.y * (pts[k0].y - worst.o.cy) < 0) n = { x: -n.x, y: -n.y };
      const budget = setting + MAX_NUDGE;
      // Every close point, each on the side of its node the move goes, needs lifting clear.
      const need: { k: number; d: number }[] = [];
      for (const v of close) {
        // Every other close sample, and the closest: the hump is smooth between them.
        for (const k of v.ks.filter((k, q) => q % 2 === 0 || k === v.at)) {
          const p = pts[k];
          if (n.x * (p.x - v.o.cx) + n.y * (p.y - v.o.cy) < 0) return null; // a node on the other side: a bow can't clear both
          const d = exitAlong(p, n, v.o, want, budget);
          if (!Number.isFinite(d)) return null;
          need.push({ k, d });
        }
      }
      const top = need.reduce((x, y) => (y.d > x.d ? y : x));
      const peak = u[top.k];
      if (peak < END_U || peak > 1 - END_U || peak <= lo || peak >= hi) return null;
      const humpAt = (uu: number) => bump(uu, peak, lo, hi);
      let height = 0.5;
      for (const { k, d } of need) height = Math.max(height, d / Math.max(1e-6, humpAt(u[k])) + 0.25);
      for (let tries = 0; tries < 3 && height <= budget + 1e-6; tries++, height *= 1.2) {
        // In show_graph's own pieces, split only at the hump (#771); in many
        // short ones where those don't follow it closely enough to clear.
        let got = bowOf(i, n, height, humpAt, [peak]);
        if (closeLenOf(i, got.pts)) got = bowOf(i, n, height, humpAt, [lo, peak, hi]);
        if (closeLenOf(i, got.pts)) got = bowOf(i, n, height, humpAt, [lo, peak, hi], true);
        if (closeLenOf(i, got.pts)) continue;
        if (!smoothEnough(i, got.pts)) return null;
        const added = worse(alongBefore, touches(got.pts, i, gridNow()));
        if (!added.length) return { got, with: [] };
        // The lines it now runs on: bow each the same way where the two run
        // together, so they keep apart, and the lines those then run on in
        // their turn (several lines along one corridor). A part of
        // this one's move if that leaves them LANES apart, or as far apart as they were
        // (#771: no further off show_graph's course than it takes), else all
        // of it.
        for (const share of [0.5, 0.75, 1]) {
          const group = liftWith(i, pts, u, (uu) => height * humpAt(uu), got, n, budget, share, hi - lo, added);
          if (group) return { got, with: group };
        }
        return null;
      }
      return null;
    };

    // 2. Around the node with the router, keeping the gap.
    const tryRoute = (): { pieces: Cubic[]; pts: Point[] } | null => {
      const s = curPieces[i][0][0], t = curPieces[i][curPieces[i].length - 1][3];
      const obstacles: Rect[] = solid.filter((b) => b.id !== c.s && b.id !== c.t).map((b) => ({ x: b.x, y: b.y, w: b.w, h: b.h }));
      const way = routeWaypoints(s, t, obstacles, { margin: setting });
      const pieces = splinePieces([s, ...way, t]);
      const rp = sample(pieces).pts;
      if (closeLenOf(i, rp) >= before) return null;
      const sm = changesOf(rp);
      if (sm.wiggles || sm.hooks) return null;
      if (worse(alongBefore, touches(rp, i, gridNow())).length) return null;
      return { pieces, pts: rp };
    };

    // #597: every bow that passes, scored by the routing order; the reroute
    // only when none of them keeps to show_graph's course.
    const strays = (ps: Point[], j = i) => {
      const original = sampleOnce(courses[j].original).pts;
      let most = 0;
      for (let k = 0; k < ps.length; k += 2) {
        let least = Infinity;
        for (const q of original) least = Math.min(least, Math.hypot(ps[k].x - q.x, ps[k].y - q.y));
        most = Math.max(most, least);
      }
      return Math.max(0, most - MAX_NUDGE);
    };
    type Cand = { how: "bowed" | "rerouted"; got: { pieces: Cubic[]; pts: Point[] }; with: { j: number; pieces: Cubic[]; pts: Point[] }[] };
    const scoreOf = (cand: Cand): RouteScore => {
      let overlap = 0;
      touches(cand.got.pts, i, gridNow()).forEach((n) => (overlap += n));
      const stray = Math.max(strays(cand.got.pts), ...cand.with.map((o) => strays(o.pts, o.j)));
      return {
        hidden: closeLenOf(i, cand.got.pts),
        departure: cand.how === "rerouted" ? Math.max(1, stray) : stray,
        overlap,
        length: lengthOf(cand.got.pts),
        controlPoints: cand.got.pieces.length - 1,
      };
    };
    const closest = u[close.reduce((a, b) => (b.least < a.least ? b : a)).at];
    const bows: Cand[] = [tryBow(), ...shortSpans(closest).map(([lo, hi]) => tryBow(lo, hi))]
      .filter((b): b is NonNullable<typeof b> => !!b)
      .map((b) => ({ how: "bowed" as const, got: b.got, with: b.with }));
    let pick = bestRoute(bows, scoreOf);
    if (!pick || pick.score.hidden > 0 || (pick.score.departure ?? 0) > 0) {
      const routed = tryRoute();
      if (routed) pick = bestRoute([...(pick ? [pick.best] : []), { how: "rerouted" as const, got: routed, with: [] }], scoreOf);
    }
    if (!pick) return false;
    record(i, pick.best.got, pick.best.how);
    for (const o of pick.best.with) record(o.j, o, "bowed");
    return pick.score.hidden === 0;
  };
  courses.forEach((c, i) => {
    want = gap;
    if (clearOne(c, i)) return;
    want = setting;
    if (!clearOne(c, i)) left.push(c.id);
  });
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { moved, left, ms: t1 - t0 };
}
