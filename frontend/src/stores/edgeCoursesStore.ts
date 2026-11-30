/**
 * The lines as drawn, for placing self-loops clear of them (#464).
 *
 * Each line routes itself as it renders, so a self-loop can't otherwise know
 * where the lines near its node run. While the graph has a self-loop, every
 * other line publishes its drawn path here and the loops read it. No line's
 * route depends on a loop, so this never feeds back.
 */
import { create } from "zustand";

interface EdgeCoursesState {
  /** Each line's SVG path, by edge id. */
  courses: Record<string, string>;
  /** Record a line's path, or forget it (null). */
  setCourse: (id: string, d: string | null) => void;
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
}));
