/**
 * Straighten show_graph's near-straight courses (#694).
 *
 * show_graph's picture sometimes draws a line a little to one side of the
 * nodes it joins, and with a slight wobble. The plainest case is a new model:
 * input_node under output_node, one projection. show_graph also writes two
 * invisible edges between that pair, to hold the two nodes in their rows, and
 * Graphviz gives each of the three edges its own lane: the invisible ones take
 * the middle and the right, so the visible line is drawn in the left lane,
 * about a sixth of the node's width left of both centres, slightly bent.
 * Like show_graph kept that course exactly.
 *
 * The routing goals (#597, utils/routeScore.ts) prefer, after nothing hidden
 * and no overlap, the shortest line and then the fewest control points. A
 * course that is already nearly straight, between two nodes it points
 * straight at, is the same course as the straight line through the two
 * centres, drawn with fewer control points. So such a course is swapped for
 * that straight line when the straight line does no worse on the higher
 * goals: it hides nothing more (no node within the gap), runs on no more of
 * the other lines, and is no longer.
 *
 * Which courses qualify (all of):
 *   - it joins two different nodes (not frames), and it is the only course
 *     between them (parallel lines keep their lanes, #388);
 *   - nearly straight: every control point of its pieces lies within
 *     `straightTolerance(chord)` of its own chord;
 *   - pointing the same way as the line between the two centres, within
 *     MAX_TURN, so the straight line is the same course moved sideways, not
 *     a different route.
 *
 * The line kept still counts as show_graph's course: it joins the same two
 * nodes the same way, so Like show_graph's agreement (courses drawn on
 * show_graph's course) is unchanged.
 */

import type { Point } from "@/stores/showGraphCurvesStore";
import { compareRoutes, type RouteScore } from "./routeScore";
import { Grid, sample, type Cubic, type SolidBox } from "./separateCourses";
import { gapTo, outlineOf } from "./clearCourses";

/** How far (units) a control point may lie off a course's chord, and the course still count as straight. */
export function straightTolerance(chord: number): number {
  return Math.min(6, Math.max(2, chord * 0.1));
}

/** The most the course's direction may differ from the centre line's, in degrees. */
export const MAX_TURN = 10;

/** Two strokes this close run together (nothingHidden's TOL). */
const TOUCH = 5;

export interface StraightenIn {
  id: string;
  pieces: Cubic[];
  /** The nodes at the course's two ends. */
  s: string;
  t: string;
}

const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** The largest distance of any of `pts` from the line through `a` and `b`. */
export function offChord(pts: Point[], a: Point, b: Point): number {
  const len = dist(a, b) || 1;
  let worst = 0;
  for (const p of pts) worst = Math.max(worst, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len);
  return worst;
}

/** Whether a course is nearly straight: its control points within the tolerance of its chord. */
export function nearlyStraight(pieces: Cubic[]): boolean {
  if (!pieces.length) return false;
  const a = pieces[0][0];
  const b = pieces[pieces.length - 1][3];
  const chord = dist(a, b);
  if (chord < 1) return false;
  return offChord(pieces.flat(), a, b) <= straightTolerance(chord);
}

/** The angle between two directions, in degrees (0..180). */
function turn(a0: Point, a1: Point, b0: Point, b1: Point): number {
  const ax = a1.x - a0.x, ay = a1.y - a0.y, bx = b1.x - b0.x, by = b1.y - b0.y;
  const c = (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1));
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

/**
 * The courses to swap for their straight centre lines, with those lines.
 * `straightBetween(s, t)` is the straight line from s's centre to t's, cut
 * at their outlines (null when there is none, e.g. the nodes overlap).
 * `gap` is the gap kept between lines and the nodes they don't join.
 */
export function straightenCourses(
  input: StraightenIn[],
  solid: SolidBox[],
  gap: number,
  straightBetween: (s: string, t: string) => Cubic[] | null,
): Map<string, Cubic[]> {
  const out = new Map<string, Cubic[]>();
  const courses = input.filter((c) => c.pieces.length);
  if (!courses.length) return out;
  const solidIds = new Set(solid.map((b) => b.id));
  const pairCount = new Map<string, number>();
  const pair = (c: StraightenIn) => [c.s, c.t].sort().join("\u0000");
  for (const c of courses) pairCount.set(pair(c), (pairCount.get(pair(c)) ?? 0) + 1);

  const outlines = solid.map(outlineOf);
  const current = courses.map((c) => sample(c.pieces).pts);
  let grid: Grid | null = null;

  /** Goals 0, 1, 2 and 3 for course `i` drawn as `pieces`. */
  const scoreOf = (i: number, pieces: Cubic[], pts: Point[]): RouteScore => {
    const c = courses[i];
    let hidden = 0;
    for (const p of pts) {
      for (const o of outlines) {
        if (o.box.id === c.s || o.box.id === c.t) continue;
        if (gapTo(p, o, gap) < gap) hidden++;
      }
    }
    grid ??= new Grid(current, Math.max(TOUCH, 10));
    let overlap = 0;
    for (const p of pts) if (grid.any(p, i, TOUCH)) overlap++;
    let length = 0;
    for (let k = 1; k < pts.length; k++) length += dist(pts[k - 1], pts[k]);
    return { hidden, overlap, length, controlPoints: pieces.length - 1 };
  };

  courses.forEach((c, i) => {
    if (c.s === c.t || !solidIds.has(c.s) || !solidIds.has(c.t)) return;
    if (pairCount.get(pair(c))! > 1) return;
    if (!nearlyStraight(c.pieces)) return;
    const line = straightBetween(c.s, c.t);
    if (!line || !line.length) return;
    const [a, b] = [c.pieces[0][0], c.pieces[c.pieces.length - 1][3]];
    const [la, lb] = [line[0][0], line[line.length - 1][3]];
    if (turn(a, b, la, lb) > MAX_TURN) return;
    // Already the straight centre line: nothing to do.
    if (c.pieces.length === line.length && dist(a, la) < 0.5 && dist(b, lb) < 0.5 && offChord(c.pieces.flat(), la, lb) < 0.5) return;
    const pts = sample(line).pts;
    const before = scoreOf(i, c.pieces, current[i]);
    const after = scoreOf(i, line, pts);
    // Fewest control points decides only after every higher goal ties or improves.
    if (compareRoutes(after, before) > 0) return;
    if (after.hidden > before.hidden || after.overlap > before.overlap) return;
    out.set(c.id, line);
    current[i] = pts;
    grid = null;
  });
  return out;
}
