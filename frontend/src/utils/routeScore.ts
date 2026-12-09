/**
 * How a line's course is judged (#597): one score, compared goal by goal in
 * the owner's order, so the router (Auto Layered and Custom), the self-loop
 * placement and the Like show_graph adjustment passes all choose by the same
 * rule. A higher goal always wins a conflict:
 *
 *   0. **Nothing hidden** (hard rule, design principle 3): no line through a
 *      node, and none within the gap of a node it doesn't connect.
 *   ½. **Like show_graph only: match show_graph.** Stay on show_graph's own
 *      course; a nudge within the #389 separation's budget (MAX_NUDGE) still
 *      counts as show_graph's course, anything further is a departure.
 *   1. **Least overlap:** lines don't run on top of one another.
 *   2. **Shortest.**
 *   3. **Fewest control points:** the fewest points a line is drawn through
 *      between its ends (one smooth curve over a chain of pieces).
 *
 * Candidates are compared lexicographically (`compareRoutes`): the first goal
 * on which two differ by more than its tolerance decides, and a tie on all of
 * them keeps the earlier candidate, so each caller's own order of preference
 * (the person's chosen side for a loop, the router's usual clearance first)
 * breaks ties.
 */

export interface Pt {
  x: number;
  y: number;
}

export interface RouteScore {
  /** Goal 0: how much of the line is hidden (through, or within the gap of, a node it doesn't connect). */
  hidden: number;
  /** Goal ½, Like show_graph only: how far the line strays from show_graph's own course, beyond the allowance. */
  departure?: number;
  /** Goal 1: how much of the line runs on other lines. */
  overlap: number;
  /** Goal 2: the line's length. */
  length: number;
  /** Goal 3: the points it is drawn through between its ends. */
  controlPoints: number;
}

/** The goals, highest first. */
export const ROUTE_GOALS = ["hidden", "departure", "overlap", "length", "controlPoints"] as const;

/**
 * How much two candidates may differ on a goal and still tie on it: any
 * difference in what is hidden, the departure or the overlap counts; length
 * within half a unit is a tie, so a hair's difference doesn't overrule the
 * caller's own preference.
 */
export const GOAL_TOLERANCE: Record<(typeof ROUTE_GOALS)[number], number> = {
  hidden: 1e-6,
  departure: 1e-6,
  overlap: 1e-6,
  length: 0.5,
  controlPoints: 0,
};

/** Negative when `a` is the better course, positive when `b` is, 0 on a tie. */
export function compareRoutes(a: RouteScore, b: RouteScore): number {
  for (const goal of ROUTE_GOALS) {
    const d = (a[goal] ?? 0) - (b[goal] ?? 0);
    if (Math.abs(d) > GOAL_TOLERANCE[goal]) return d;
  }
  return 0;
}

/** True when a course meets goals 0 to 1 perfectly: nothing hidden, no departure, no overlap. */
export const flawless = (s: RouteScore) =>
  s.hidden <= GOAL_TOLERANCE.hidden && (s.departure ?? 0) <= GOAL_TOLERANCE.departure && s.overlap <= GOAL_TOLERANCE.overlap;

/**
 * The best of `candidates` by `compareRoutes`, the earliest on a tie; null
 * when there are none. Candidates may be given lazily (a generator), and
 * `stopAt`, when it says a candidate can't be beaten on the goals that
 * matter to the caller, ends the search there.
 */
export function bestRoute<T>(
  candidates: Iterable<T>,
  scoreOf: (c: T) => RouteScore | null,
  stopAt: (s: RouteScore) => boolean = () => false,
): { best: T; score: RouteScore } | null {
  let out: { best: T; score: RouteScore } | null = null;
  for (const c of candidates) {
    const s = scoreOf(c);
    if (!s) continue;
    if (!out || compareRoutes(s, out.score) < 0) out = { best: c, score: s };
    if (stopAt(s)) break;
  }
  return out;
}

/** The length of a polyline. */
export function lengthOf(pts: Pt[]): number {
  let l = 0;
  for (let k = 1; k < pts.length; k++) l += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
  return l;
}

/**
 * The control points of an SVG path as the app draws its lines (M, L, Q, C,
 * H, V, absolute or relative): the points it is drawn through between its
 * ends, one for each join between two pieces. A straight line or a single
 * curve has none; show_graph's three-piece course has two.
 */
export function controlPointsOf(d: string): number {
  const tokens = d.match(/[MLHVQCSTZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const per: Record<string, number> = { L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, S: 4 };
  let pieces = 0;
  let cmd = "";
  let left = 0;
  for (const t of tokens) {
    if (/^[A-Z]$/i.test(t)) {
      cmd = t.toUpperCase();
      left = 0;
      continue;
    }
    if (cmd === "M") {
      // Pairs after an M's first are lines.
      left++;
      if (left > 2 && left % 2 === 0) pieces++;
      continue;
    }
    const n = per[cmd];
    if (!n) continue;
    left++;
    if (left % n === 0) pieces++;
  }
  return Math.max(0, pieces - 1);
}
