/**
 * The boxes a line between two nodes must keep clear of (#914, #967).
 *
 * Every node but the line's own two. A composition's frame is a container,
 * not an obstacle, for a line that has an end inside it: that line has to
 * cross the frame's edge to reach its member. A line with neither end inside a
 * frame doesn't belong to it, and drawn across it, it runs behind the frame
 * (design principle 3, nothing hidden on the graph).
 *
 * Layered and Like show_graph lay frames out as clusters, so their lines keep
 * out of frames they don't belong to by construction. Force and Radial place
 * nodes freely (#916 keeps outside nodes out of frames), so their lines are
 * routed around those frames here: `foreignFrames` adds them as obstacles.
 */
import type { Rect } from "./edgeRouter";

/** The fields of a React Flow node (or its internal record) this reads. */
export interface LookupNode {
  type?: string;
  hidden?: boolean;
  parentId?: string;
  position?: { x: number; y: number };
  internals?: { positionAbsolute?: { x: number; y: number } };
  measured?: { width?: number; height?: number };
}

/** Is `id` the frame `frame`, or inside it at any depth? */
export function insideFrame(lookup: Map<string, LookupNode>, id: string, frame: string): boolean {
  for (let c: string | undefined = id, i = 0; c && i < 64; c = lookup.get(c)?.parentId, i++) {
    if (c === frame) return true;
  }
  return false;
}

export function lineObstacles(
  lookup: Map<string, LookupNode>,
  a: string,
  b: string,
  opts: { foreignFrames?: boolean } = {},
): Rect[] {
  const out: Rect[] = [];
  lookup.forEach((n, id) => {
    if (id === a || id === b) return;
    if (n.type === "compositionNode") {
      if (!opts.foreignFrames || n.hidden || insideFrame(lookup, a, id) || insideFrame(lookup, b, id)) return;
    }
    const pos = n.internals?.positionAbsolute ?? n.position;
    if (!pos) return;
    out.push({ x: pos.x, y: pos.y, w: n.measured?.width ?? 150, h: n.measured?.height ?? 60 });
  });
  return out;
}

/** The styles whose lines route around frames they don't belong to (#967). */
export const ROUTES_AROUND_FRAMES = new Set(["force", "radial"]);
