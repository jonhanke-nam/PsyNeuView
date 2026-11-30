/**
 * A projection from a node to itself, drawn as a loop on the node (#425), as
 * show_graph draws a RecurrentTransferMechanism's or an LCA's recurrent
 * projection.
 *
 * The loop leaves the node's outline at one point and comes back at another
 * (two distinct attachment points, design principle 3: no two arrows meet at
 * one point), on the side of the node the fewest other arrows use: the right,
 * as Graphviz puts it, unless the node's other arrows come and go there.
 */
import type { Oval } from "./edgeLanes";

interface Point {
  x: number;
  y: number;
}

/** The sides a loop can take, in order of preference: right (Graphviz's), left, below, above. */
const SIDES = [0, Math.PI, Math.PI / 2, -Math.PI / 2];

/** Half the angle between the loop's two ends, around the side's direction. */
export const LOOP_SPREAD_RAD = (28 * Math.PI) / 180;

const angleGap = (a: number, b: number) => {
  let d = Math.abs(a - b) % (2 * Math.PI);
  if (d > Math.PI) d = 2 * Math.PI - d;
  return d;
};

/** How far the nearest other arrow must be from a side's direction for the loop to take it. */
export const LOOP_CLEARANCE_RAD = LOOP_SPREAD_RAD + (20 * Math.PI) / 180;

/**
 * The direction (radians, screen coordinates: 0 is right, π/2 is down) of the
 * side the loop goes on: the first side, in order of preference, that the
 * node's other arrows keep clear of (LOOP_CLEARANCE_RAD), so the loop sits on
 * the right, where show_graph draws it, unless an arrow leaves there; failing
 * that, the side furthest from every other arrow. `others` are the centres of
 * the nodes at the far ends of the node's other arrows.
 */
export function selfLoopSide(oval: Oval, others: Point[]): number {
  const aims = others
    .filter((p) => Math.hypot(p.x - oval.cx, p.y - oval.cy) > 1e-6)
    .map((p) => Math.atan2(p.y - oval.cy, p.x - oval.cx));
  if (!aims.length) return SIDES[0];
  const gapAt = (side: number) => Math.min(...aims.map((a) => angleGap(a, side)));
  const clear = SIDES.find((side) => gapAt(side) >= LOOP_CLEARANCE_RAD);
  if (clear !== undefined) return clear;
  let best = SIDES[0];
  for (const side of SIDES) if (gapAt(side) > gapAt(best) + 1e-3) best = side;
  return best;
}

export interface SelfLoop {
  /** Where the loop leaves the node and where it comes back: two different points. */
  start: Point;
  end: Point;
  /** The SVG path, from start to end. */
  path: string;
  /** The loop's farthest point from the node, where its label sits. */
  apex: Point;
}

/**
 * The loop on `oval`'s `side`. `onOutline` moves a point on the oval onto the
 * node's drawn outline (an octagon's, say), along the same ray.
 */
export function selfLoopGeometry(
  oval: Oval,
  side: number,
  onOutline: (p: Point) => Point = (p) => p,
  size = 1,
): SelfLoop {
  const rim = (angle: number): Point => {
    // The point on the oval in that screen direction.
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const t = 1 / Math.sqrt((ux / (oval.a || 1)) ** 2 + (uy / (oval.b || 1)) ** 2);
    return onOutline({ x: oval.cx + ux * t, y: oval.cy + uy * t });
  };
  const start = rim(side - LOOP_SPREAD_RAD);
  const end = rim(side + LOOP_SPREAD_RAD);
  // How far the loop reaches out: with the node's size, within reason.
  const reach = size * Math.min(70, Math.max(26, 0.6 * Math.min(oval.a, oval.b) + 14));
  const ux = Math.cos(side), uy = Math.sin(side);
  const pull = reach * (4 / 3);
  const c1 = { x: start.x + ux * pull, y: start.y + uy * pull };
  const c2 = { x: end.x + ux * pull, y: end.y + uy * pull };
  const path = `M ${start.x} ${start.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`;
  // A cubic's midpoint: (P0 + 3 P1 + 3 P2 + P3) / 8.
  const apex = {
    x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
    y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
  };
  return { start, end, path, apex };
}

/** A node's box, in the same coordinates as the loop: a loop must not enter one. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The points along an SVG path as the app draws its lines (M, L, Q and C,
 * absolute), about `step` units apart, for measuring what a loop would touch.
 */
export function pathPoints(d: string, step = 4): Point[] {
  const tokens = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? [];
  const out: Point[] = [];
  let cur: Point | null = null;
  let start: Point | null = null;
  let cmd = "";
  let i = 0;
  const num = () => Number(tokens[i++]);
  const curve = (ctrl: Point[], end: Point) => {
    const from = cur as Point;
    const all = [from, ...ctrl, end];
    let len = 0;
    for (let k = 1; k < all.length; k++) len += Math.hypot(all[k].x - all[k - 1].x, all[k].y - all[k - 1].y);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, u = 1 - t;
      if (ctrl.length === 2) {
        const [c1, c2] = ctrl;
        out.push({
          x: u * u * u * from.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
          y: u * u * u * from.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
        });
      } else if (ctrl.length === 1) {
        const [c] = ctrl;
        out.push({ x: u * u * from.x + 2 * u * t * c.x + t * t * end.x, y: u * u * from.y + 2 * u * t * c.y + t * t * end.y });
      } else {
        out.push({ x: from.x + (end.x - from.x) * t, y: from.y + (end.y - from.y) * t });
      }
    }
    cur = end;
  };
  while (i < tokens.length) {
    if (/^[MLQCZ]$/i.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    if (cmd === "Z") {
      if (cur && start) curve([], start);
      continue;
    }
    if (i >= tokens.length || Number.isNaN(Number(tokens[i]))) break;
    if (cmd === "M") {
      cur = start = { x: num(), y: num() };
      out.push(cur);
      cmd = "L"; // further pairs after an M are lines
    } else if (!cur) {
      break;
    } else if (cmd === "L") {
      curve([], { x: num(), y: num() });
    } else if (cmd === "Q") {
      const c = { x: num(), y: num() };
      curve([c], { x: num(), y: num() });
    } else if (cmd === "C") {
      const c1 = { x: num(), y: num() }, c2 = { x: num(), y: num() };
      curve([c1, c2], { x: num(), y: num() });
    } else {
      break;
    }
  }
  return out;
}

/** How near another line may come to a loop: a little more than the 5 units at which two strokes read as one (#389). */
export const LOOP_LINE_CLEARANCE = 8;

/** The sides tried, in order of preference: the four of `SIDES`, then the four corners between them. */
const ALL_SIDES = [...SIDES, Math.PI / 4, (3 * Math.PI) / 4, -Math.PI / 4, (-3 * Math.PI) / 4];
/** The loop sizes tried on each side, as a share of its usual reach. */
const SIZES = [1, 0.75, 1.3];

const segDist = (p: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};

/** What a candidate loop touches: the length along it within the clearance of another line, and the length inside another node. */
export function loopContact(loop: Point[], lines: Point[][], boxes: Box[] = [], clearance = LOOP_LINE_CLEARANCE) {
  let onLines = 0, inNodes = 0;
  for (let k = 1; k < loop.length; k++) {
    const p = loop[k];
    const len = Math.hypot(p.x - loop[k - 1].x, p.y - loop[k - 1].y);
    let near = false;
    for (const line of lines) {
      for (let j = 1; j < line.length && !near; j++) if (segDist(p, line[j - 1], line[j]) < clearance) near = true;
      if (near) break;
    }
    if (near) onLines += len;
    if (boxes.some((b) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h)) inNodes += len;
  }
  return { onLines, inNodes };
}

/**
 * The loop on `oval`, placed clear of `lines`, the other lines as drawn (as
 * points, see `pathPoints`), and of `boxes`, the other nodes (#464). Each
 * side is tried in order of preference, at the usual size first and then
 * smaller and larger; the first loop that touches no line and enters no node
 * is taken. If every one touches something, the one that touches least, a
 * node counting far more than a line.
 */
export function placeSelfLoop(
  oval: Oval,
  lines: Point[][],
  onOutline: (p: Point) => Point = (p) => p,
  boxes: Box[] = [],
): SelfLoop & { side: number; size: number } {
  // Only what lies near the node can touch a loop on it.
  const far = Math.max(oval.a, oval.b) + 1.3 * 70 * (4 / 3) + LOOP_LINE_CLEARANCE;
  const nearBy = (p: Point) => Math.abs(p.x - oval.cx) < far && Math.abs(p.y - oval.cy) < far;
  const near = lines.filter((l) => l.some(nearBy));
  const nearBoxes = boxes.filter(
    (b) => b.x < oval.cx + far && b.x + b.w > oval.cx - far && b.y < oval.cy + far && b.y + b.h > oval.cy - far,
  );
  let best: (SelfLoop & { side: number; size: number }) | null = null;
  let bestCost = Infinity;
  for (const size of SIZES) {
    for (const side of ALL_SIDES) {
      const loop = selfLoopGeometry(oval, side, onOutline, size);
      const { onLines, inNodes } = loopContact(pathPoints(loop.path, 3), near, nearBoxes);
      if (onLines === 0 && inNodes === 0) return { ...loop, side, size };
      const cost = onLines + 100 * inNodes;
      if (cost < bestCost - 1e-6) {
        bestCost = cost;
        best = { ...loop, side, size };
      }
    }
  }
  return best as SelfLoop & { side: number; size: number };
}
