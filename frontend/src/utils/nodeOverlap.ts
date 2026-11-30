/**
 * Nodes never overlap other nodes (design principle 3, #389).
 *
 * The automatic layouts keep nodes apart themselves. A saved (Custom) layout
 * can still put two nodes on top of each other: positions written for nodes
 * of another size (the type and role tags on, a longer name), a hand-edited
 * sidecar, or a bundled layout that was simply off. So when a saved layout is
 * applied, two nodes whose boxes overlap by more than a few pixels are nudged
 * apart, minimally and the same way every time:
 *
 * - Only the overlap is resolved. One node of the pair moves, the shortest way
 *   out (right, down, left or up, in that order on a tie), just far enough to
 *   leave a small gap. Every node that overlaps nothing stays exactly where
 *   it was saved.
 * - The node that moves is the later of the two in reading order (top to
 *   bottom, then left to right, then by id), so the result does not depend on
 *   the order the nodes arrive in.
 * - A moved node that then lands on another pushes that one along the same
 *   way, so a row packed too tight opens up in one direction instead of
 *   scattering.
 *
 * A drop on the canvas is settled as it lands (#503), and saved settled:
 * otherwise the next open would draw the dropped node away from where the
 * layout file puts it. There the dropped node gives way (clearDroppedNodes):
 * it moves just clear of what it landed on, nodes and open frames alike, and
 * no node the user didn't touch moves.
 *
 * Siblings are compared within their own parent (positions inside a frame are
 * relative to it). Open composition frames are left out: their room among
 * their neighbours is utils/frameRoom.ts's.
 */

import type { Node } from "@xyflow/react";

/** Boxes may touch, or overlap by a border's width; more than this is an overlap. */
export const OVERLAP_TOLERANCE = 4;
/** The clear space a nudged node is given from the node it overlapped. */
export const NUDGE_GAP = 8;

type Way = "right" | "down" | "left" | "up";
/** The tie-break order: the graph reads left to right and top to bottom. */
const WAYS: Way[] = ["right", "down", "left", "up"];

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far two boxes overlap on each axis (negative: the space between them). */
function overlapOf(a: Box, b: Box): { dx: number; dy: number } {
  return {
    dx: Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x),
    dy: Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y),
  };
}

/** How far `b` would move each way to clear `a` by `gap`. */
function waysOut(a: Box, b: Box, gap: number): Record<Way, number> {
  return {
    right: a.x + a.w + gap - b.x,
    down: a.y + a.h + gap - b.y,
    left: b.x + b.w + gap - a.x,
    up: b.y + b.h + gap - a.y,
  };
}

function shift(p: { x: number; y: number }, way: Way, by: number): { x: number; y: number } {
  if (way === "right") return { x: p.x + by, y: p.y };
  if (way === "left") return { x: p.x - by, y: p.y };
  if (way === "down") return { x: p.x, y: p.y + by };
  return { x: p.x, y: p.y - by };
}

export interface OverlapOptions {
  tolerance?: number;
  gap?: number;
}

/** Whether two boxes overlap by more than `tolerance` on both axes. */
export function boxesOverlap(a: Box, b: Box, tolerance = OVERLAP_TOLERANCE): boolean {
  const { dx, dy } = overlapOf(a, b);
  return dx > tolerance && dy > tolerance;
}

/**
 * Nudge overlapping nodes apart. Edits positions in place (each moved node
 * gets a new `position` object) and returns the ids of the nodes moved, in
 * the order they first moved. Nodes that overlap nothing are untouched.
 */
export function separateOverlappingNodes(
  nodes: Node[],
  sizeOf: (n: Node) => { w: number; h: number },
  options: OverlapOptions = {},
): string[] {
  const tolerance = options.tolerance ?? OVERLAP_TOLERANCE;
  const gap = options.gap ?? NUDGE_GAP;

  const parents = new Set<string>();
  for (const n of nodes) if (n.parentId) parents.add(n.parentId);
  const isOpenFrame = (n: Node) => n.type === "compositionNode" && parents.has(n.id);

  const groups = new Map<string, Node[]>();
  for (const n of nodes) {
    if (n.hidden || isOpenFrame(n)) continue;
    if (n.type !== "mechanismNode" && n.type !== "compositionNode") continue;
    const key = n.parentId ?? "";
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(n);
  }

  const moved: string[] = [];
  for (const siblings of groups.values()) {
    if (siblings.length < 2) continue;
    const sizes = new Map(siblings.map((n) => [n.id, sizeOf(n)]));
    const box = (n: Node): Box => ({ x: n.position.x, y: n.position.y, ...sizes.get(n.id)! });
    // Reading order, fixed before anything moves, decides who gives way.
    const rank = new Map(
      [...siblings]
        .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((n, i) => [n.id, i]),
    );
    const ordered = [...siblings].sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    const way = new Map<string, Way>();

    // Each node only ever moves one way, so the passes settle; the cap is a
    // guard against a pathological pile, not a step the usual case reaches.
    for (let pass = 0; pass < 50; pass++) {
      let changed = false;
      for (let i = 0; i < ordered.length; i++) {
        for (let j = i + 1; j < ordered.length; j++) {
          const [a, b] = [ordered[i], ordered[j]];
          if (!boxesOverlap(box(a), box(b), tolerance)) continue;
          // The later node gives way, unless it has been moved already and
          // the earlier one not: a moved node pushes what it lands on along.
          const [stay, go] = way.has(b.id) && !way.has(a.id) ? [b, a] : [a, b];
          const out = waysOut(box(stay), box(go), gap);
          const chosen =
            way.get(go.id) ??
            way.get(stay.id) ??
            WAYS.reduce((best, w) => (out[w] < out[best] ? w : best), WAYS[0]);
          const by = out[chosen];
          if (by <= 0) continue;
          go.position = shift(go.position, chosen, by);
          if (!way.has(go.id)) {
            way.set(go.id, chosen);
            moved.push(go.id);
          }
          changed = true;
        }
      }
      if (!changed) break;
    }
  }
  return moved;
}

/** "Two nodes overlapped; moved BIAS slightly." The once-per-load notice. */
export function overlapNotice(movedLabels: string[]): string {
  const names = movedLabels.length <= 3
    ? movedLabels.join(", ")
    : `${movedLabels.slice(0, 3).join(", ")} and ${movedLabels.length - 3} more`;
  const count = movedLabels.length === 1 ? "Two nodes" : "Some nodes";
  return (
    `${count} overlapped in the saved layout; moved ${names} slightly so all are visible. ` +
    "The layout file is unchanged until you next move a node or save the layout."
  );
}

/** The clear space a dropped node is given from an open frame: frameRoom.ts's gap. */
export const FRAME_GAP = 12;

/**
 * Move each dropped node just clear of what it was dropped on (#503). Only
 * the dropped nodes move; every other node and frame stays where it is.
 *
 * A dropped node that overlaps a sibling (by more than `tolerance`) or comes
 * within FRAME_GAP of an open frame is moved one way (right, down, left or
 * up) until it is clear of all of them, NUDGE_GAP from a node and FRAME_GAP
 * from a frame. The way taken is the one that moves it least; on a tie, in
 * that order. A dropped frame is left to frameRoom.ts, which keeps it put and
 * moves what it covers. Dropped nodes are not obstacles to one another: they
 * were moved together. Edits positions in place; returns the ids moved.
 *
 * `allowed`, when given, says where a node may go: a way whose clear place it
 * refuses is not taken, so the least move is the least of those it allows.
 * With inputs and outputs kept on their rows while dragging (#219), an input
 * or output gives way only sideways, and any other node never goes above the
 * outputs' row or below the inputs' row. If no way is allowed the node stays.
 */
export function clearDroppedNodes(
  nodes: Node[],
  dropped: ReadonlySet<string>,
  sizeOf: (n: Node) => { w: number; h: number },
  options: OverlapOptions & { allowed?: (n: Node, at: { x: number; y: number }) => boolean } = {},
): string[] {
  const tolerance = options.tolerance ?? OVERLAP_TOLERANCE;
  const gap = options.gap ?? NUDGE_GAP;
  const isFrame = (n: Node) => n.type === "compositionNode";
  const counts = (n: Node) => !n.hidden && (n.type === "mechanismNode" || isFrame(n));
  const moved: string[] = [];
  for (const d of nodes) {
    if (!dropped.has(d.id) || !counts(d) || isFrame(d)) continue;
    const parent = d.parentId ?? "";
    const others = nodes
      .filter((o) => o.id !== d.id && !dropped.has(o.id) && counts(o) && (o.parentId ?? "") === parent)
      .map((o) => ({ frame: isFrame(o), box: { ...o.position, ...sizeOf(o) } }));
    const size = sizeOf(d);
    const hits = (p: { x: number; y: number }) => {
      const b = { ...p, ...size };
      return others.filter((o) => {
        if (!o.frame) return boxesOverlap(o.box, b, tolerance);
        const g = FRAME_GAP;
        return b.x < o.box.x + o.box.w + g && o.box.x < b.x + b.w + g && b.y < o.box.y + o.box.h + g && o.box.y < b.y + b.h + g;
      });
    };
    if (hits(d.position).length === 0) continue;
    let best: { at: { x: number; y: number }; by: number } | null = null;
    for (const w of WAYS) {
      let at = d.position;
      let by = 0;
      for (let step = 0; step < 100; step++) {
        const now = hits(at);
        if (now.length === 0) break;
        const need = Math.max(...now.map((o) => waysOut(o.box, { ...at, ...size }, o.frame ? FRAME_GAP : gap)[w]));
        at = shift(at, w, need);
        by += need;
      }
      if (hits(at).length !== 0 || (options.allowed && !options.allowed(d, at))) continue;
      if (!best || by < best.by) best = { at, by };
    }
    if (!best) continue;
    d.position = best.at;
    moved.push(d.id);
  }
  return moved;
}

/** "Nodes never overlap: moved PREDICTION just clear…" Said when a drop overlapped (#503). */
export function dropOverlapNotice(movedLabels: string[]): string {
  const names = movedLabels.length <= 3
    ? movedLabels.join(", ")
    : `${movedLabels.slice(0, 3).join(", ")} and ${movedLabels.length - 3} more`;
  return `Nodes never overlap: moved ${names} just clear, so every node is visible.`;
}
