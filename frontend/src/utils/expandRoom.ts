/**
 * Expanding a node makes room for it (#866).
 *
 * An expanded node shows its ports, function and roles, and grows to hold
 * them. It used to grow in place, over its neighbours and their arrows. Now
 * the graph opens up around it, as a view of the layout, never a change to it:
 *
 * - The layout itself (the model store's positions, what a layout file saves,
 *   what the automatic layouts compute) stays the layout of the graph with
 *   every node folded. Only what is drawn moves, as the canvas already does
 *   for the wider type tags (utils/viewTransform.ts, #288). Folding the node
 *   again puts everything back exactly, and a saved layout is never changed
 *   by expanding a node.
 * - The expanded node grows about its own centre, so it stays where the eye
 *   is.
 * - Every other node keeps its side of it: whatever lies to its right moves
 *   right, together, and so on for left, above and below, each side as far as
 *   it must for the nearest node on that side to clear the expanded node, and
 *   no further. A side with room to spare doesn't move. Moving whole sides
 *   together never brings two nodes closer, so no new overlap appears
 *   anywhere, rows stay rows, and inputs stay on the bottom and outputs on
 *   top (#212).
 * - Inside an open composition, its frame grows by as much as its members
 *   spread, and then makes room for itself among its own neighbours the same
 *   way.
 *
 * Pure: the canvas measures the boxes and draws the result.
 */

import type { Node } from "@xyflow/react";

export interface Size {
  w: number;
  h: number;
}
export interface Offset {
  dx: number;
  dy: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The clear space kept between an expanded node and the neighbours it moves, at most (px). */
export const ROOM_GAP = 24;
/** Centres this close on an axis count as level: a node beside the expanded one in its row only moves sideways. */
const LEVEL = 2;

export interface Room {
  /** How far each moved node is drawn from where the layout puts it (in its parent's coordinates). */
  offsets: Map<string, Offset>;
  /** An open composition's frame drawn larger, to hold its spread members. */
  frames: Map<string, Size>;
}

export interface RoomInput {
  /** The nodes as laid out (canonical positions; a member's is relative to its frame). */
  nodes: Node[];
  /** Each expanded node's size as drawn, by id. */
  expanded: Map<string, Size>;
  /** A node's size in the layout: folded, for an expanded node; a frame at its set size. */
  sizeOf: (n: Node) => Size;
  gap?: number;
}

/** A box grown to `size`, about the centre of `b`. */
function grownAbout(b: Box, size: Size): Box {
  return { x: b.x - (size.w - b.w) / 2, y: b.y - (size.h - b.h) / 2, w: size.w, h: size.h };
}

/** The space between two boxes on their clearer axis (negative: they overlap). */
function separation(a: Box, b: Box): number {
  const sx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const sy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.max(sx, sy);
}

/**
 * Make room for one box growing from `was` to `now` among `others` (boxes by
 * id, edited in place). Returns how far each side moved: right, left, down, up.
 */
function makeRoom(was: Box, now: Box, others: Map<string, Box>, gap: number): void {
  const cx = was.x + was.w / 2;
  const cy = was.y + was.h / 2;
  const side = (c: number, at: number) => (c > at + LEVEL ? 1 : c < at - LEVEL ? -1 : 0);
  const entries = [...others.entries()]
    .map(([id, b]) => ({
      id,
      b,
      kx: side(b.x + b.w / 2, cx),
      ky: side(b.y + b.h / 2, cy),
      // The room it had from the folded node; it keeps that much, up to `gap`.
      keep: Math.min(gap, separation(was, b)),
    }))
    // A node that already overlapped the folded one is left to the overlap
    // nudge (utils/nodeOverlap.ts): moving a whole side for it would be a
    // change of layout, not room for the expansion.
    .filter((e) => e.keep >= 0 && (e.kx !== 0 || e.ky !== 0))
    // Reading order, so the result doesn't depend on the order nodes come in.
    .sort((p, q) => p.b.y - q.b.y || p.b.x - q.b.x || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  const shift = { right: 0, left: 0, down: 0, up: 0 };
  const at = (e: (typeof entries)[number]): Box => ({
    x: e.b.x + (e.kx > 0 ? shift.right : e.kx < 0 ? -shift.left : 0),
    y: e.b.y + (e.ky > 0 ? shift.down : e.ky < 0 ? -shift.up : 0),
    w: e.b.w,
    h: e.b.h,
  });
  // Each pass clears every node still too close; a side only ever moves
  // further out, which only ever adds room, so one node never undoes another
  // and this settles within two passes.
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const e of entries) {
      const b = at(e);
      if (separation(now, b) >= e.keep - 0.01) continue;
      const needX =
        e.kx > 0 ? now.x + now.w + e.keep - b.x : e.kx < 0 ? b.x + b.w - (now.x - e.keep) : Infinity;
      const needY =
        e.ky > 0 ? now.y + now.h + e.keep - b.y : e.ky < 0 ? b.y + b.h - (now.y - e.keep) : Infinity;
      if (needX <= needY) {
        if (e.kx > 0) shift.right += needX;
        else shift.left += needX;
      } else if (e.ky > 0) shift.down += needY;
      else shift.up += needY;
      moved = true;
    }
    if (!moved) break;
  }
  for (const e of entries) {
    const b = at(e);
    e.b.x = b.x;
    e.b.y = b.y;
  }
  // Nodes left out above (level with the centre on both axes, or already
  // overlapping) stay where they are.
}

/**
 * Where to draw each node so every expanded node has room (#866). Nodes with
 * no offset are drawn where the layout puts them; with nothing expanded, none
 * has one.
 */
export function roomForExpanded({ nodes, expanded, sizeOf, gap = ROOM_GAP }: RoomInput): Room {
  const offsets = new Map<string, Offset>();
  const frames = new Map<string, Size>();
  if (expanded.size === 0) return { offsets, frames };

  const visible = nodes.filter((n) => !n.hidden);
  const byId = new Map(visible.map((n) => [n.id, n]));
  const groups = new Map<string, Node[]>();
  for (const n of visible) {
    const key = n.parentId ?? "";
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(n);
  }
  const depth = (id: string): number => {
    let d = 0;
    for (let p = byId.get(id)?.parentId; p && d < 50; p = byId.get(p)?.parentId) d++;
    return d;
  };

  // Each node's box as drawn so far, in its parent's coordinates.
  const box = new Map<string, Box>();
  for (const n of visible) {
    const s = sizeOf(n);
    box.set(n.id, { x: n.position.x, y: n.position.y, w: s.w, h: s.h });
  }
  // What grows in each group: expanded nodes, and frames whose members spread.
  const growing = new Map<string, Map<string, Box>>();
  const grow = (id: string, to: Box) => {
    const key = byId.get(id)?.parentId ?? "";
    (growing.get(key) ?? growing.set(key, new Map()).get(key)!).set(id, to);
  };
  for (const [id, size] of expanded) {
    const b = box.get(id);
    if (!b || (size.w <= b.w + 0.5 && size.h <= b.h + 0.5)) continue;
    grow(id, grownAbout(b, { w: Math.max(size.w, b.w), h: Math.max(size.h, b.h) }));
  }

  // Innermost groups first: a frame grows once its members have spread.
  const order = [...groups.keys()].sort((a, b) => (b ? depth(b) + 1 : 0) - (a ? depth(a) + 1 : 0));
  for (const key of order) {
    const members = groups.get(key)!;
    const grows = growing.get(key);
    if (!grows) continue;
    const before = new Map(members.map((n) => [n.id, { ...box.get(n.id)! }]));
    const queue = [...grows.entries()].sort(
      ([a, p], [b, q]) => p.y - q.y || p.x - q.x || (a < b ? -1 : a > b ? 1 : 0),
    );
    for (const [id, to] of queue) {
      const was = box.get(id)!;
      const others = new Map(members.filter((n) => n.id !== id).map((n) => [n.id, box.get(n.id)!]));
      // Its growth is about where it is drawn now (another may have moved it).
      const now = { x: to.x + (was.x - before.get(id)!.x), y: to.y + (was.y - before.get(id)!.y), w: to.w, h: to.h };
      makeRoom(was, now, others, gap);
      box.set(id, now);
    }
    // The frame round them grows by as much as they spread past where they were.
    if (!key || !byId.has(key)) continue;
    const span = (bs: Iterable<Box>) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const b of bs) {
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y);
        x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
      }
      return { x0, y0, x1, y1 };
    };
    const was = span(before.values());
    const now = span(members.map((n) => box.get(n.id)!));
    const left = Math.max(0, was.x0 - now.x0);
    const up = Math.max(0, was.y0 - now.y0);
    const right = Math.max(0, now.x1 - was.x1);
    const down = Math.max(0, now.y1 - was.y1);
    if (left + up + right + down < 0.5) continue;
    // Members are placed from the frame's corner: it moves out by `left` and
    // `up`, so they move in by as much to stay where they are drawn.
    for (const n of members) {
      const b = box.get(n.id)!;
      b.x += left;
      b.y += up;
    }
    const f = box.get(key)!;
    const size = { w: f.w + left + right, h: f.h + up + down };
    frames.set(key, size);
    grow(key, { x: f.x - left, y: f.y - up, w: size.w, h: size.h });
  }

  for (const n of visible) {
    const b = box.get(n.id)!;
    const dx = b.x - n.position.x;
    const dy = b.y - n.position.y;
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) offsets.set(n.id, { dx, dy });
  }
  return { offsets, frames };
}

/** A position drawn with its room (#866). */
export function withRoom(id: string, p: { x: number; y: number }, room: Room): { x: number; y: number } {
  const o = room.offsets.get(id);
  return o ? { x: p.x + o.dx, y: p.y + o.dy } : p;
}

/** Back from a drawn position to the layout's (#866): a drag arrives as drawn. */
export function withoutRoom(id: string, p: { x: number; y: number }, room: Room): { x: number; y: number } {
  const o = room.offsets.get(id);
  return o ? { x: p.x - o.dx, y: p.y - o.dy } : p;
}

// ---------------------------------------------------------------------------
// The folded size of each expanded node, for everything that works on the
// layout rather than on what is drawn: the automatic layouts, the overlap
// nudge, a frame's fit. The canvas keeps it current.

const expandedIds = new Set<string>();
const foldedSizes = new Map<string, Size>();

/** The nodes now expanded, by id (the canvas says). */
export function noteExpandedIds(ids: Iterable<string>): void {
  expandedIds.clear();
  for (const id of ids) expandedIds.add(id);
}

/** A node's size as drawn while folded (the canvas says, whenever it changes). */
export function noteFoldedSize(id: string, size: Size): void {
  if (size.w > 0 && size.h > 0) foldedSizes.set(id, { w: size.w, h: size.h });
}

/** A node's size as last drawn folded, if it has been. */
export function foldedSize(id: string): Size | null {
  return foldedSizes.get(id) ?? null;
}

/** Whether the node is expanded now. */
export function isExpandedId(id: string): boolean {
  return expandedIds.has(id);
}

/**
 * The size the layout gives a node: for an expanded node, its folded size,
 * when it has been drawn folded; otherwise null (use the size as drawn).
 */
export function layoutSizeOverride(id: string): Size | null {
  return expandedIds.has(id) ? foldedSizes.get(id) ?? null : null;
}

/** Forget everything (tests). */
export function resetExpandRoom(): void {
  expandedIds.clear();
  foldedSizes.clear();
}
