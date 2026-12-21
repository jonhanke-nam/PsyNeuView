/**
 * With learning shown, each projection that learns is drawn as show_graph
 * draws it: a diamond of its own between its sender and receiver (#469).
 *
 * show_graph (`_render_projection_as_node`) splits the projection's line in
 * two at the diamond: a line with no arrowhead from the sender to it, an
 * arrow from it to the receiver. The learning projection that changes the
 * projection's weights ends on the diamond. Which projections learn, and the
 * diamond's colour, come from show_graph's own description where the backend
 * read it (`showGraphLearning`); otherwise from the model's learning
 * projections, whose receiver is the projection they change.
 */

import type { Edge, Node } from "@xyflow/react";
import { SHOW_GRAPH_EDGE_COLORS, type ShowGraphEdge } from "./projectionLook";
import { clearCentre, type Box } from "./clearSpot";

/** The diamond's node type in React Flow (components/graph/LearnedProjectionNode). */
export const LEARNED_PROJECTION_NODE = "learnedProjectionNode";

export interface LearnedProjectionData {
  /** The projection's name, shown inside the diamond. */
  label: string;
  /** The id of the projection's edge (its first half, sender to diamond), which a click selects. */
  projectionId: string;
  /** Always show_graph's diamond (nodeShapeFor reads it). */
  showGraphShape: "diamond";
  /** The outline's colour token, show_graph's colour for the projection. */
  stroke: string;
}

/** One diamond of show_graph's picture with learning shown (sandbox_worker.show_graph_learned_projections). */
export interface ShowGraphLearnedProjection {
  name: string;
  shape?: string;
  color?: string;
  penwidth?: string;
  sender?: string | null;
  receiver?: string | null;
  learning?: string[];
}

/** show_graph's picture with learning shown, as the backend read it. */
export interface ShowGraphLearning {
  shapes?: Record<string, string>;
  edges?: ShowGraphEdge[];
  projections?: ShowGraphLearnedProjection[];
}

/** The edge id of a learned projection's second half, diamond to receiver. */
export const toReceiverId = (projectionId: string) => `${projectionId}::to-receiver`;

/** Whether a node is a learned projection's diamond. */
export const isLearnedProjectionNode = (n: { type?: string }) => n.type === LEARNED_PROJECTION_NODE;

/**
 * The projections to draw as diamonds: show_graph's, where its picture with
 * learning shown came with the model; else each projection a learning
 * projection ends on.
 */
export function learnedProjectionsFor(
  look: ShowGraphLearning | null | undefined,
  learningProjections: { receiver?: { mechanism?: string | null } | null }[],
  edges: Edge[],
): ShowGraphLearnedProjection[] {
  if (look?.projections?.length) return look.projections;
  const ids = new Set(edges.filter((e) => e.type === "projectionEdge").map((e) => e.id));
  const names = new Set<string>();
  for (const p of learningProjections) {
    const name = p.receiver?.mechanism;
    if (name && ids.has(name)) names.add(name);
  }
  return [...names].map((name) => ({ name, shape: "diamond", color: "black" }));
}

/**
 * Draw each learned projection as its diamond: add the diamond node, and
 * split the projection's edge at it. The first half keeps the projection's
 * id (so the Inspector, a run's values and the code cursor still find it) and
 * ends at the diamond; the second leaves the diamond for the receiver. Both
 * halves, and the diamond, select the projection. Edits the arrays in place;
 * returns the diamonds' ids by projection id.
 */
export function splitLearnedProjections(
  nodes: Node[],
  edges: Edge[],
  learned: ShowGraphLearnedProjection[],
): Map<string, string> {
  const made = new Map<string, string>();
  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const l of learned) {
    const edge = edges.find((e) => e.id === l.name && e.type === "projectionEdge");
    if (!edge || made.has(edge.id)) continue;
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) continue;
    // Named as show_graph names it: after the projection.
    const id = nodeIds.has(l.name) ? `${l.name} (projection)` : l.name;
    const source = nodes.find((n) => n.id === edge.source)!;
    const target = nodes.find((n) => n.id === edge.target)!;
    const data: LearnedProjectionData = {
      label: l.name,
      projectionId: edge.id,
      showGraphShape: "diamond",
      stroke: SHOW_GRAPH_EDGE_COLORS[(l.color ?? "black").toLowerCase()] ?? SHOW_GRAPH_EDGE_COLORS.black,
    };
    nodes.push({
      id,
      type: LEARNED_PROJECTION_NODE,
      // Between its ends until a layout places it (placeLearnedProjections).
      position: {
        x: (source.position.x + target.position.x) / 2,
        y: (source.position.y + target.position.y) / 2,
      },
      // Its place is its ends' business: it isn't dragged, and no layout saves it.
      draggable: false,
      ...(source.parentId && source.parentId === target.parentId ? { parentId: source.parentId } : {}),
      data: data as unknown as Record<string, unknown>,
    });
    nodeIds.add(id);
    const halfData = { ...(edge.data ?? {}), projectionId: edge.id };
    edges.push({
      ...edge,
      id: toReceiverId(edge.id),
      source: id,
      sourceHandle: undefined,
      data: { ...halfData, learnedHalf: "to-receiver" },
    });
    edge.target = id;
    edge.targetHandle = undefined;
    edge.markerEnd = undefined;
    edge.data = { ...halfData, learnedHalf: "from-sender" };
    made.set(edge.id, id);
  }
  return made;
}

/**
 * Put each diamond midway between its sender and receiver, for a layout that
 * didn't place it itself (a custom one: the diamonds aren't saved). Where a
 * node already sits there, the diamond moves aside, across the line between
 * its ends, to the nearest place clear of every node (#389: nothing hidden).
 * `size` gives a node's box.
 */
export function placeLearnedProjections(
  nodes: Node[],
  edges: Edge[],
  size: (n: Node) => { w: number; h: number },
): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const GAP = 12;
  for (const n of nodes) {
    if (!isLearnedProjectionNode(n)) continue;
    const projectionId = (n.data as unknown as LearnedProjectionData).projectionId;
    const into = edges.find((e) => e.id === projectionId);
    const out = edges.find((e) => e.id === toReceiverId(projectionId));
    const s = into && byId.get(into.source);
    const t = out && byId.get(out.target);
    const centre = (m: Node) => {
      const { w, h } = size(m);
      return { x: m.position.x + w / 2, y: m.position.y + h / 2 };
    };
    const { w, h } = size(n);
    const others: Box[] = nodes
      .filter((m) => m !== n && m.parentId === n.parentId && !m.hidden && m.type !== "compositionNode")
      .map((m) => ({ x: m.position.x, y: m.position.y, ...size(m) }));
    // Positions are relative to a node's frame: only ends in the diamond's own
    // frame place it between them. Otherwise it stays near where it is, but
    // never on a node.
    if (!s || !t || s.parentId !== n.parentId || t.parentId !== n.parentId) {
      const at = clearCentre(centre(n), { w, h }, others, GAP);
      n.position = { x: at.x - w / 2, y: at.y - h / 2 };
      continue;
    }
    const a = centre(s), b = centre(t);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // Across the line between the ends.
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const across = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    // Aside across the line first, nearest first; else the nearest clear place
    // round the midpoint. Never on a node (it used to fall back to the midpoint).
    const step = Math.max(8, Math.min(w, h) / 2);
    const across60 = Array.from({ length: 60 }, (_, k) => {
      const d = Math.ceil((k + 1) / 2) * step * ((k + 1) % 2 ? 1 : -1);
      return { x: mid.x + across.x * d, y: mid.y + across.y * d };
    });
    const at = clearCentre(mid, { w, h }, others, GAP, across60);
    n.position = { x: at.x - w / 2, y: at.y - h / 2 };
  }
}

/**
 * Whether a node must have been measured on the page before saved positions
 * are made clear (GraphCanvas, #420): every node placed by its drawn size. A
 * learned projection's diamond is one: it is as wide as its long name (on
 * Montague, over 700 units). Placed before it was measured, it took a plain
 * node's assumed size, landed on a spot clear for that, and was drawn over
 * the Learning Mechanism beside it (#952; the first attempt of about one CI
 * run in two since at least 2026-12-20).
 */
export function placedByDrawnSize(n: { type?: string; hidden?: boolean }): boolean {
  return !n.hidden && (n.type === "mechanismNode" || n.type === "compositionNode" || isLearnedProjectionNode(n));
}
