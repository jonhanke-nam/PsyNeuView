/**
 * The lines as drawn, for placing self-loops clear of them (#464).
 *
 * Each line routes itself as it renders, so a self-loop can't otherwise know
 * where the lines near its node run. While the graph has a self-loop, every
 * other line publishes its drawn path here and the loops read it. No line's
 * route depends on a loop, so this never feeds back.
 *
 * #771: the loops publish theirs too, apart, so two nodes' loops keep clear
 * of each other. Each gives way only to the loops that come before it
 * (`earlierLoops`, one fixed order), so this never feeds back either.
 */
import { create } from "zustand";

interface EdgeCoursesState {
  /** Each line's SVG path, by edge id. */
  courses: Record<string, string>;
  /** Record a line's path, or forget it (null). */
  setCourse: (id: string, d: string | null) => void;
  /** Each self-loop's node and SVG path, by edge id. */
  loops: Record<string, { node: string; d: string }>;
  /** Record a self-loop's path, or forget it (null). */
  setLoop: (id: string, loop: { node: string; d: string } | null) => void;
}

export const useEdgeCourses = create<EdgeCoursesState>((set, get) => ({
  courses: {},
  setCourse: (id, d) => {
    const courses = get().courses;
    if (d === null ? !(id in courses) : courses[id] === d) return;
    const next = { ...courses };
    if (d === null) delete next[id];
    else next[id] = d;
    set({ courses: next });
  },
  loops: {},
  setLoop: (id, loop) => {
    const loops = get().loops;
    const was = loops[id];
    if (loop === null ? !was : was?.d === loop.d && was.node === loop.node) return;
    const next = { ...loops };
    if (loop === null) delete next[id];
    else next[id] = loop;
    set({ loops: next });
  },
}));

/**
 * The drawn self-loops that loop `id` on `node` gives way to (#771): those
 * before it by node name, then by edge. Only those starting within `reach` of
 * `at` (the node's centre), as one string of paths, so a loop is placed again
 * only when one near it has changed.
 */
export function earlierLoops(
  loops: EdgeCoursesState["loops"],
  id: string,
  node: string,
  at: { x: number; y: number },
  reach: number,
): string {
  const before = (n: string, e: string) => (n === node ? e < id : n < node);
  return Object.keys(loops)
    .filter((e) => before(loops[e].node, e))
    .sort()
    .map((e) => loops[e].d)
    .filter((d) => {
      const [x, y] = (d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
      return Math.abs(x - at.x) < reach && Math.abs(y - at.y) < reach;
    })
    .join("|");
}
