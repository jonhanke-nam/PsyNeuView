/**
 * A place for a box clear of every other box (#389: nothing hidden).
 *
 * For a node a custom layout doesn't place: a learned projection's diamond
 * (never saved), or a node the layout has no position for. It goes as near
 * the place it wants as it can, and never on another node. The search used
 * to give up after a fixed number of steps and fall back to the place it
 * wanted, on top of whatever was there: on Montague with learning shown, the
 * diamond landed on the Learning Mechanism when the boxes drawn on the page
 * were bigger than the estimate (#913, CI run 50700120793).
 */

import type { Edge, Node } from "@xyflow/react";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether two boxes come within `gap` of each other. */
export function boxesMeet(a: Box, b: Box, gap: number): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

/**
 * The centre nearest `want` at which a `w`×`h` box meets none of `others`
 * (within `gap`). Tries `first` in order (a caller's preferred places), then
 * rings of growing size round `want`; the result is always clear.
 */
export function clearCentre(
  want: { x: number; y: number },
  size: { w: number; h: number },
  others: Box[],
  gap: number,
  first: { x: number; y: number }[] = [],
): { x: number; y: number } {
  const { w, h } = size;
  const clear = (c: { x: number; y: number }) => {
    const box = { x: c.x - w / 2, y: c.y - h / 2, w, h };
    return others.every((o) => !boxesMeet(box, o, gap));
  };
  if (clear(want)) return want;
  for (const c of first) if (clear(c)) return c;
  const step = Math.max(8, Math.min(w, h) / 2);
  // Rings round `want`, nearest first; points on each ring sorted by distance.
  for (let r = 1; r <= 100; r++) {
    const ring: { x: number; y: number }[] = [];
    for (let i = -r; i <= r; i++) {
      ring.push({ x: want.x + i * step, y: want.y - r * step }, { x: want.x + i * step, y: want.y + r * step });
      if (i !== -r && i !== r) ring.push({ x: want.x - r * step, y: want.y + i * step }, { x: want.x + r * step, y: want.y + i * step });
    }
    ring.sort((a, b) => Math.hypot(a.x - want.x, a.y - want.y) - Math.hypot(b.x - want.x, b.y - want.y));
    for (const c of ring) if (clear(c)) return c;
  }
  // Past every box: below the lowest one.
  const bottom = Math.max(...others.map((o) => o.y + o.h), want.y);
  return { x: want.x, y: bottom + gap + h / 2 };
}

/**
 * Move each node in `unplaced` that meets another node to the nearest clear
 * place next to the placed nodes it is connected to (their middle), or round
 * where it is when it has none. Only mechanisms, among the nodes of their own
 * frame; one already clear stays where it is. Edits the nodes in place.
 */
export function placeUnplacedClear(
  nodes: Node[],
  edges: Edge[],
  unplaced: ReadonlySet<string>,
  size: (n: Node) => { w: number; h: number },
  gap = 12,
): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const shown = (m: Node) => !m.hidden && m.type !== "compositionNode";
  for (const n of nodes) {
    if (!unplaced.has(n.id) || n.type !== "mechanismNode" || n.hidden) continue;
    const { w, h } = size(n);
    const others: Box[] = nodes
      .filter((m) => m !== n && m.parentId === n.parentId && shown(m))
      .map((m) => ({ x: m.position.x, y: m.position.y, ...size(m) }));
    const box = { x: n.position.x, y: n.position.y, w, h };
    if (others.every((o) => !boxesMeet(box, o, gap))) continue;
    const neighbours = edges
      .flatMap((e) => (e.source === n.id ? [e.target] : e.target === n.id ? [e.source] : []))
      .map((id) => byId.get(id))
      .filter((m): m is Node => !!m && m.parentId === n.parentId && shown(m) && !unplaced.has(m.id));
    const centreOf = (m: Node) => {
      const s = size(m);
      return { x: m.position.x + s.w / 2, y: m.position.y + s.h / 2 };
    };
    const want = neighbours.length
      ? {
          x: neighbours.reduce((t, m) => t + centreOf(m).x, 0) / neighbours.length,
          y: neighbours.reduce((t, m) => t + centreOf(m).y, 0) / neighbours.length,
        }
      : { x: n.position.x + w / 2, y: n.position.y + h / 2 };
    const at = clearCentre(want, { w, h }, others, gap);
    n.position = { x: at.x - w / 2, y: at.y - h / 2 };
  }
}
