/**
 * Fitting the graph inside the space the canvas's overlays leave free (#533).
 *
 * A few things are drawn over the canvas: the Legend, the zoom controls, the
 * focus breadcrumb and the validation strip. A fit that ignores them can put
 * a node under one (design principle 3: nothing on the graph hidden). Fit
 * first tries the plain fit, filling the canvas (#54); when no node lands
 * under an overlay that is the answer, so the usual view is unchanged. When
 * one would, Fit looks for the largest rectangle that keeps clear of every
 * overlay (each overlay is kept out by trimming one side of the canvas: the
 * one that costs least) and fits the graph inside it.
 *
 * All boxes here are on screen, in pixels from the canvas's top left;
 * `Rect`s in graph units are React Flow's.
 */

import type { Rect, Viewport } from "@xyflow/react";

/** A box on screen: left, top, right, bottom, in px from the canvas's top left. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface FitOptions {
  margin?: number;
  minZoom?: number;
  maxZoom?: number;
}

/** Two boxes overlap by more than `slack` px both ways. */
export function overlaps(a: Box, b: Box, slack = 0.5): boolean {
  return Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;
}

/** `r` (graph units) on screen under viewport `v`. */
export function toScreen(r: Rect, v: Viewport): Box {
  return {
    x0: r.x * v.zoom + v.x,
    y0: r.y * v.zoom + v.y,
    x1: (r.x + r.width) * v.zoom + v.x,
    y1: (r.y + r.height) * v.zoom + v.y,
  };
}

/**
 * The ids of the nodes that lie, at least in part, under an overlay. The
 * nothing-hidden check (#533): it must be empty.
 */
export function nodesUnderOverlays(nodes: (Box & { id: string })[], overlays: Box[]): string[] {
  return nodes.filter((n) => overlays.some((o) => overlaps(n, o))).map((n) => n.id);
}

/**
 * The viewport that shows `bounds` as large as fits inside `free`, with
 * `margin` px on every side, centred in it. The margin shrinks on a box too
 * small for it (never more than a tenth of a side); the zoom is held within
 * [minZoom, maxZoom].
 */
export function fitInBox(bounds: Rect, free: Box, { margin = 24, minZoom = 0, maxZoom = Infinity }: FitOptions = {}): Viewport {
  const width = free.x1 - free.x0;
  const height = free.y1 - free.y0;
  const mx = Math.min(margin, width * 0.1);
  const my = Math.min(margin, height * 0.1);
  const zx = bounds.width > 0 ? (width - 2 * mx) / bounds.width : Infinity;
  const zy = bounds.height > 0 ? (height - 2 * my) / bounds.height : Infinity;
  let zoom = Math.min(zx, zy);
  if (!Number.isFinite(zoom)) zoom = 1;
  zoom = Math.min(Math.max(zoom, minZoom), maxZoom);
  return {
    x: free.x0 + width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: free.y0 + height / 2 - (bounds.y + bounds.height / 2) * zoom,
    zoom,
  };
}

/**
 * Every rectangle of the canvas that keeps clear of all the overlays, made by
 * trimming, for each overlay, one side of the canvas past it. Rectangles with
 * no room left are dropped; with no overlays, the whole canvas.
 */
export function freeBoxes(width: number, height: number, overlays: Box[]): Box[] {
  const inside = overlays
    .map((o) => ({ x0: Math.max(0, o.x0), y0: Math.max(0, o.y0), x1: Math.min(width, o.x1), y1: Math.min(height, o.y1) }))
    .filter((o) => o.x1 > o.x0 && o.y1 > o.y0);
  let boxes: Box[] = [{ x0: 0, y0: 0, x1: width, y1: height }];
  for (const o of inside) {
    const next: Box[] = [];
    for (const b of boxes) {
      if (!overlaps(b, o, 0)) {
        next.push(b);
        continue;
      }
      // Trim one side of `b` past the overlay: left, right, top or bottom.
      next.push(
        { ...b, x0: Math.max(b.x0, o.x1) },
        { ...b, x1: Math.min(b.x1, o.x0) },
        { ...b, y0: Math.max(b.y0, o.y1) },
        { ...b, y1: Math.min(b.y1, o.y0) },
      );
    }
    boxes = next.filter((b) => b.x1 - b.x0 > 1 && b.y1 - b.y0 > 1);
  }
  return boxes;
}

/**
 * The fit for a canvas `width` × `height` with `overlays` on it.
 *
 * `bounds` is everything drawn, in graph units; `nodes` the node boxes, in
 * graph units. The plain fit (the whole canvas) wins when it leaves every
 * node clear of the overlays. Otherwise the fit inside the free rectangle
 * that shows the graph largest (ties: the one with the most room), so the
 * whole drawn graph, nodes and lines, keeps clear of them. With no free
 * rectangle at all (overlays everywhere), the plain fit.
 */
export function fitAvoidingOverlays(
  bounds: Rect,
  nodes: Rect[],
  width: number,
  height: number,
  overlays: Box[],
  opts: FitOptions = {},
): Viewport {
  const whole = { x0: 0, y0: 0, x1: width, y1: height };
  const plain = fitInBox(bounds, whole, opts);
  if (overlays.length === 0) return plain;
  const covered = nodes.some((n) => {
    const s = toScreen(n, plain);
    return overlays.some((o) => overlaps(s, o));
  });
  if (!covered) return plain;
  let best: { v: Viewport; area: number } | null = null;
  for (const b of freeBoxes(width, height, overlays)) {
    const v = fitInBox(bounds, b, opts);
    const area = (b.x1 - b.x0) * (b.y1 - b.y0);
    if (!best || v.zoom > best.v.zoom + 1e-9 || (Math.abs(v.zoom - best.v.zoom) <= 1e-9 && area > best.area)) {
      best = { v, area };
    }
  }
  return best ? best.v : plain;
}

/**
 * The pan, at the same zoom, that brings `keep` (screen) inside `free` with
 * `margin` px to spare (less on a box too small for it), moving as little as
 * it can. Along an axis where `keep` is larger than the room, it is centred.
 */
function panInto(keep: Box, free: Box, margin: number): { dx: number; dy: number } {
  const axis = (a0: number, a1: number, f0: number, f1: number) => {
    const m = Math.min(margin, (f1 - f0) * 0.1);
    const lo = f0 + m;
    const hi = f1 - m;
    if (a1 - a0 > hi - lo) return (lo + hi) / 2 - (a0 + a1) / 2;
    if (a0 < lo) return lo - a0;
    if (a1 > hi) return hi - a1;
    return 0;
  };
  return { dx: axis(keep.x0, keep.x1, free.x0, free.x1), dy: axis(keep.y0, keep.y1, free.y0, free.y1) };
}

/**
 * The nodes (graph units) wholly on a `width` × `height` canvas under
 * viewport `v`: what the person could see.
 */
export function visibleNodes(nodes: Rect[], v: Viewport, width: number, height: number): Rect[] {
  return nodes.filter((n) => {
    const s = toScreen(n, v);
    return s.x0 >= -0.5 && s.y0 >= -0.5 && s.x1 <= width + 0.5 && s.y1 <= height + 0.5;
  });
}

/**
 * The canvas's space changed while the view was the user's (#533): their
 * zoom and position are kept, unless the change hid something they could
 * see: a node of `seen` (graph units, wholly on the canvas before) is now
 * off it. Then the view is nudged, at the same zoom and by the shortest pan,
 * to bring `seen` back into view, clear of the overlays where it fits. A node
 * the user had left under an overlay themselves is their choice and moves
 * nothing. Returns `v` itself when nothing needs to move.
 */
export function nudgeIntoView(
  v: Viewport,
  seen: Rect[],
  width: number,
  height: number,
  overlays: Box[],
  margin = 24,
): Viewport {
  if (seen.length === 0 || width <= 0 || height <= 0) return v;
  const canvas: Box = { x0: 0, y0: 0, x1: width, y1: height };
  const screen = seen.map((n) => toScreen(n, v));
  const covered = screen.some((s) => s.x0 < -0.5 || s.y0 < -0.5 || s.x1 > width + 0.5 || s.y1 > height + 0.5);
  if (!covered) return v;
  const keep: Box = {
    x0: Math.min(...screen.map((s) => s.x0)),
    y0: Math.min(...screen.map((s) => s.y0)),
    x1: Math.max(...screen.map((s) => s.x1)),
    y1: Math.max(...screen.map((s) => s.y1)),
  };
  // The free rectangle that takes the shortest pan, among those that hold it;
  // when none does, the canvas.
  let best: { dx: number; dy: number } | null = null;
  for (const f of freeBoxes(width, height, overlays)) {
    if (keep.x1 - keep.x0 > f.x1 - f.x0 || keep.y1 - keep.y0 > f.y1 - f.y0) continue;
    const p = panInto(keep, f, margin);
    if (!best || Math.hypot(p.dx, p.dy) < Math.hypot(best.dx, best.dy)) best = p;
  }
  const { dx, dy } = best ?? panInto(keep, canvas, margin);
  if (dx === 0 && dy === 0) return v;
  return { x: v.x + dx, y: v.y + dy, zoom: v.zoom };
}
