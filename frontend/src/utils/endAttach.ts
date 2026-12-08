/**
 * Where each line meets a node, and keeping those points apart (#587;
 * design principle 3, #388/#403).
 *
 * Each line works out its own two attachment points (ProjectionEdge.tsx): it
 * faces the node at its other end, shifted to its own side when it shares
 * both nodes with another line (#388), and spread within a fan of lines
 * leaving one port (#944/#946). Each of those rules looks only at lines that
 * share something with this one. Two lines that share nothing but the node,
 * yet face the same way from it, still land on one point: in Cohen & Huston's
 * horse race, the pair of lines between WORDS HIDDEN and RESPONSE and the pair
 * between WORDS HIDDEN and TASK face the same way from WORDS HIDDEN, so the
 * four ends met at two points on its right side, a pixel apart.
 *
 * `naturalEnds` is that per-line rule as a pure function, so a line can work
 * out where every other line on its node attaches; `spreadEnds` then moves
 * apart the ends that crowd together on one node, and leaves every other end
 * exactly where it was.
 */
import {
  fanAttachPoint, laneOffsetFor, offsetAttach, ovalBoundaryPoint, ovalOf, type Oval,
} from "./edgeLanes";

export interface P { x: number; y: number }

/** A line as React Flow holds it, with what the attachment rules read. */
export interface EdgeLike {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data?: unknown;
}

export interface AttachSettings {
  /** Settings ▸ bundle edges: spread fans and lanes. */
  bundleEdges: boolean;
  edgeLaneGap: number;
  /** #947: per-line placements (a dragged connection dot), by line id. */
  edgeAttach: Record<string, { s?: number; t?: number }>;
  /** #282: per-port placements (Alt-dragged), by node and port. */
  portOverrides: Record<string, Record<string, number> | undefined>;
}

/** #388: the room each line between the same two nodes gets. */
export const PAIR_SPACING_PX = 9;

/**
 * Ends closer than this read as one point: about an arrowhead's width at the
 * default size (10), and twice the distance at which two strokes read as one
 * (TOL in nothingHidden.ts). Ends already this far apart are not moved.
 */
export const END_MIN_GAP_PX = 10;

/** A line's sideways offset within the lines sharing its two nodes (#388). */
export function pairOffsetOf(e: EdgeLike): number {
  const d = (e.data ?? {}) as { pairBundleIndex?: number; pairBundleSize?: number; pairBundleSign?: number };
  const size = d.pairBundleSize ?? 1;
  if (size <= 1) return 0;
  return ((d.pairBundleIndex ?? 0) - (size - 1) / 2) * (d.pairBundleSign ?? 1) * 2 * PAIR_SPACING_PX;
}

export interface NaturalEnds {
  /** The ends on each node's oval, before the shape's own outline (#192). */
  s: P;
  t: P;
  /** An end placed by hand, which stays where it was put. */
  sManual: boolean;
  tManual: boolean;
  /** The line's sideways bow, as the router is asked for it. */
  bowOffset: number;
  /** The shared-hub lane, for ProjectionEdge's own use. */
  lane: { hubOffset: number; hub: "source" | "target" | null; bowOffset: number };
  sOval: Oval;
  tOval: Oval;
}

/**
 * Where a line (not a self-loop) attaches on its two nodes by the per-line
 * rules alone: the attachment ProjectionEdge has always drawn. Null until
 * both nodes are measured.
 */
export function naturalEnds(e: EdgeLike, edges: EdgeLike[], nodeLookup: Map<string, unknown>, st: AttachSettings): NaturalEnds | null {
  const sOval = ovalOf(nodeLookup.get(e.source) as never);
  const tOval = ovalOf(nodeLookup.get(e.target) as never);
  if (!sOval || !tOval) return null;
  const bundleSize = ((e.data ?? {}) as { pairBundleSize?: number }).pairBundleSize ?? 1;
  const pairOffset = pairOffsetOf(e);
  const lane = bundleSize > 1
    ? { hubOffset: 0, hub: null as "source" | "target" | null, bowOffset: pairOffset }
    : st.bundleEdges
      ? laneOffsetFor(e.id, e.source, e.sourceHandle, e.target, e.targetHandle, edges, nodeLookup, st.edgeLaneGap)
      : { hubOffset: 0, hub: null as "source" | "target" | null, bowOffset: 0 };
  // #947: per-edge override (plain drag) wins over #282 per-port override
  // (Alt drag); either one is a manual placement that suppresses auto-fan.
  const sOv = st.edgeAttach[e.id]?.s ?? (e.sourceHandle ? st.portOverrides[e.source]?.[e.sourceHandle] : undefined);
  const tOv = st.edgeAttach[e.id]?.t ?? (e.targetHandle ? st.portOverrides[e.target]?.[e.targetHandle] : undefined);
  // Fan-out/fan-in spreading (lever 2): only for real bundles, with no manual
  // placement and no shared-hub lane (those spread via offsetAttach below).
  const canFan = st.bundleEdges && bundleSize <= 1 && lane.hub === null;
  const sFan = canFan && sOv == null ? fanAttachPoint(e.id, sOval, e.source, e.sourceHandle, "source", edges, nodeLookup) : null;
  const tFan = canFan && tOv == null ? fanAttachPoint(e.id, tOval, e.target, e.targetHandle, "target", edges, nodeLookup) : null;
  // #946: spread the shared-hub attachment along the oval by the lane offset.
  const sHub = lane.hub === "source" && sOv == null ? offsetAttach(sOval, tOval.cx, tOval.cy, lane.hubOffset) : null;
  const tHub = lane.hub === "target" && tOv == null ? offsetAttach(tOval, sOval.cx, sOval.cy, lane.hubOffset) : null;
  // #388: lines between the same two nodes attach at different points on
  // each, shifted to the line's own side.
  const sPair = pairOffset && sOv == null ? offsetAttach(sOval, tOval.cx, tOval.cy, pairOffset) : null;
  const tPair = pairOffset && tOv == null ? offsetAttach(tOval, sOval.cx, sOval.cy, -pairOffset) : null;
  const at = (o: Oval, angle: number) => ({ x: o.cx + o.a * Math.cos(angle), y: o.cy + o.b * Math.sin(angle) });
  return {
    s: sOv != null ? at(sOval, sOv) : (sPair ?? sHub ?? sFan ?? ovalBoundaryPoint(sOval, tOval.cx, tOval.cy)),
    t: tOv != null ? at(tOval, tOv) : (tPair ?? tHub ?? tFan ?? ovalBoundaryPoint(tOval, sOval.cx, sOval.cy)),
    sManual: sOv != null,
    tManual: tOv != null,
    bowOffset: lane.bowOffset,
    lane,
    sOval,
    tOval,
  };
}

/** One line's end on a node, for `spreadEnds`. */
export interface NodeEnd {
  /** `${edgeId}|s` or `${edgeId}|t`. */
  key: string;
  at: P;
  /** Which way the line heads off from this end: a point some way along it. */
  heading: () => P;
  /**
   * The node at the line's other end. Lines between the same two nodes keep
   * the order round the node they were given (#388: each on its own side).
   */
  other?: string;
}

/**
 * Distance along an oval's outline, and back: `at` gives a point's position
 * (from the rightmost point, clockwise on screen), `point` the point at a
 * position (any number; it wraps).
 */
export function outlineArc(o: Oval, samples = 360) {
  const cum: number[] = [0];
  const pt = (t: number) => ({ x: o.cx + o.a * Math.cos(t), y: o.cy + o.b * Math.sin(t) });
  let prev = pt(0);
  for (let i = 1; i <= samples; i++) {
    const p = pt((2 * Math.PI * i) / samples);
    cum.push(cum[i - 1] + Math.hypot(p.x - prev.x, p.y - prev.y));
    prev = p;
  }
  const perimeter = cum[samples] || 1;
  const at = (p: P) => {
    let t = Math.atan2((p.y - o.cy) / (o.b || 1), (p.x - o.cx) / (o.a || 1));
    if (t < 0) t += 2 * Math.PI;
    const f = (t / (2 * Math.PI)) * samples;
    const i = Math.min(samples - 1, Math.floor(f));
    return cum[i] + (cum[i + 1] - cum[i]) * (f - i);
  };
  const point = (s: number) => {
    let v = s % perimeter;
    if (v < 0) v += perimeter;
    let lo = 0, hi = samples;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= v) lo = m; else hi = m; }
    const f = cum[hi] > cum[lo] ? (v - cum[lo]) / (cum[hi] - cum[lo]) : 0;
    return pt((2 * Math.PI * (lo + f)) / samples);
  };
  return { perimeter, at, point };
}

/**
 * Positions in the given order, each at least `gap` past the one before,
 * as close as can be to `want` (least squares): pool-adjacent-violators on
 * want[i] - i·gap.
 */
export function settle(want: number[], gap: number): number[] {
  const blocks: { sum: number; n: number }[] = [];
  want.forEach((w, i) => {
    blocks.push({ sum: w - i * gap, n: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1], a = blocks[blocks.length - 2];
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  });
  const out: number[] = [];
  for (const b of blocks) for (let k = 0; k < b.n; k++) out.push(b.sum / b.n + out.length * gap);
  return out;
}

const wrap = (a: number) => {
  let v = a;
  while (v <= -Math.PI) v += 2 * Math.PI;
  while (v > Math.PI) v -= 2 * Math.PI;
  return v;
};

/**
 * Move apart the ends on one node that crowd together. Ends are taken in
 * order round the node; a run of ends each within twice the gap of the next
 * is a group, and a group with two ends closer than END_MIN_GAP_PX is laid
 * out again: in the order the lines head off (so they don't cross as they
 * leave), at least the gap apart, each moved as little as that allows. Every
 * other end stays exactly where it was. Returns the moved ends by key.
 */
export function spreadEnds(oval: Oval, ends: NodeEnd[], gap = END_MIN_GAP_PX): Map<string, P> {
  const out = new Map<string, P>();
  if (ends.length < 2) return out;
  const items = ends
    .map((e) => ({ ...e, angle: Math.atan2(e.at.y - oval.cy, e.at.x - oval.cx) }))
    .sort((p, q) => p.angle - q.angle || (p.key < q.key ? -1 : 1));
  // Start the walk round the node after the widest empty stretch, so a group
  // straddling the ±π seam stays one group.
  let widest = -1, start = 0;
  for (let i = 0; i < items.length; i++) {
    const room = i === items.length - 1
      ? items[0].angle + 2 * Math.PI - items[i].angle
      : items[i + 1].angle - items[i].angle;
    if (room > widest) { widest = room; start = (i + 1) % items.length; }
  }
  const ring = [...items.slice(start), ...items.slice(0, start)];
  const arc = outlineArc(oval);
  const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
  const groups: (typeof ring)[] = [];
  for (const it of ring) {
    const g = groups[groups.length - 1];
    if (g && dist(g[g.length - 1].at, it.at) < 2 * gap) g.push(it);
    else groups.push([it]);
  }
  for (const g of groups) {
    if (g.length < 2) continue;
    let crowded = false;
    for (let k = 1; k < g.length && !crowded; k++) crowded = dist(g[k - 1].at, g[k].at) < gap;
    if (!crowded) continue;
    // Positions along the outline (arc length), relative to the group's
    // middle and unwrapped across the seam. Along the outline, not by angle:
    // near the tip of a wide, flat oval a turn of the angle hardly moves the
    // point, and ends spread by angle there stayed on one point.
    const mid = arc.at(g[Math.floor(g.length / 2)].at);
    const rel = g.map((it) => {
      let d = arc.at(it.at) - mid;
      if (d > arc.perimeter / 2) d -= arc.perimeter;
      if (d < -arc.perimeter / 2) d += arc.perimeter;
      return d;
    });
    const meanRel = rel.reduce((sum, v) => sum + v, 0) / g.length;
    // Never round the node twice.
    const step = Math.min(gap, (0.8 * arc.perimeter) / g.length);
    const meanDir = (() => { const p = arc.point(mid + meanRel); return Math.atan2(p.y - oval.cy, p.x - oval.cx); })();
    // In the order the lines head off, round the node the same way. Seen
    // from the node's centre, not from each end: ends a pixel apart heading
    // to two bends a few units apart would otherwise be ordered by where they
    // happen to start, and cross as they leave.
    const order = g
      .map((it, k) => {
        const h = it.heading();
        return { it, k, head: wrap(Math.atan2(h.y - oval.cy, h.x - oval.cx) - meanDir) };
      })
      .sort((p, q) => p.head - q.head || p.k - q.k);
    // #388: lines sharing both nodes keep their sides: among the slots they
    // took, they go in the order they had.
    const byOther = new Map<string, number[]>();
    order.forEach(({ it }, slot) => {
      if (it.other != null) (byOther.get(it.other) ?? byOther.set(it.other, []).get(it.other)!).push(slot);
    });
    for (const slots of byOther.values()) {
      if (slots.length < 2) continue;
      const mates = slots.map((k) => order[k]).sort((p, q) => rel[p.k] - rel[q.k] || p.k - q.k);
      slots.forEach((k, i) => { order[k] = mates[i]; });
    }
    // Each end as little moved as it can be, keeping that order and the
    // gap: the closest such layout (least squares, by pooling adjacent
    // violators), so an end with room around it stays where it was.
    const placed = settle(order.map(({ k }) => rel[k]), step);
    order.forEach(({ it }, slot) => {
      const d = placed[slot] - rel[order[slot].k];
      if (Math.abs(d) > 0.01) out.set(it.key, arc.point(mid + placed[slot]));
    });
  }
  return out;
}
