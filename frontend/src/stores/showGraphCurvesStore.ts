/**
 * Edge courses from show_graph's own drawing, for the "Like show_graph" layout
 * (#23). Set when that layout is applied, cleared when any other is.
 *
 * Each curve is in flow coordinates and belongs to the node positions it was
 * made for: an edge draws it only while its two nodes are still there, so
 * moving a node hands its edges back to normal routing at once.
 */

import { create } from "zustand";

export interface Point {
  x: number;
  y: number;
}

export interface ShowGraphCurve {
  /**
   * The course as drawn: show_graph's own cubic Bézier pieces (start, two
   * control points, end), cut at the source's and target's outlines (#416).
   */
  pieces: [Point, Point, Point, Point][];
  /** The same course sampled as a polyline, for placing labels and bends. */
  points: Point[];
  /** Where the source and target nodes were (absolute top-left) when it was made. */
  source: Point;
  target: Point;
  /**
   * show_graph's names for the course's two ends. They differ from the
   * edge's own when it attaches to an open frame's port: show_graph draws
   * that projection to or from the member inside (#73).
   */
  ends?: [string, string];
  /** Those members, and where they were when it was made. */
  inner?: { id: string; at: Point }[];
  /**
   * Nudged a few units off show_graph's course, apart from another line it
   * ran on top of (#389; utils/separateCourses.ts).
   */
  separated?: boolean;
  /**
   * Drawn as the straight line through its two nodes' centres: show_graph's
   * course was nearly straight, a little to one side (#694;
   * utils/straightenCourses.ts).
   */
  straightened?: boolean;
  /**
   * Moved off a node it came within the gap of (#525; utils/clearCourses.ts):
   * bowed away in one smooth bend, or rerouted around it.
   */
  cleared?: "bowed" | "rerouted";
}

interface ShowGraphCurvesState {
  curves: Record<string, ShowGraphCurve>;
  setCurves: (curves: Record<string, ShowGraphCurve>) => void;
  clear: () => void;
}

export const useShowGraphCurves = create<ShowGraphCurvesState>((set, get) => ({
  curves: {},
  setCurves: (curves) => set({ curves }),
  clear: () => {
    if (Object.keys(get().curves).length) set({ curves: {} });
  },
}));

/**
 * Whether a curve still fits: both nodes, and any member inside a frame it
 * runs to (`positionOf`), are where it was made for.
 */
export function curveFits(
  curve: ShowGraphCurve,
  source: Point | undefined,
  target: Point | undefined,
  positionOf?: (id: string) => Point | undefined,
): boolean {
  const near = (a: Point, b: Point | undefined) => !!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1;
  return (
    near(curve.source, source) &&
    near(curve.target, target) &&
    (curve.inner ?? []).every((m) => near(m.at, positionOf?.(m.id)))
  );
}
