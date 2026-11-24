/**
 * "Nothing hidden on the graph" score (#389), as pure functions, so the canvas
 * (read from the page by e2e/nothing-hidden.spec.ts) and show_graph's own
 * picture (laid out by Graphviz) are scored by the same rule, and the CI
 * ratchet's comparison can be unit-tested.
 *
 * All lengths are in one unit: flow units on the canvas, points for Graphviz.
 * Each line is expected sampled every STEP along its length (see `resample`).
 *
 * The score counts:
 *   - lines through nodes: a line inside the oval of a node it doesn't
 *     connect to (composition frames are left out: lines enter them on purpose);
 *   - nodes on nodes: node boxes (not frames) that intersect;
 *   - lines on lines: pairs of lines running within TOL of each other for
 *     longer than SUBSTANTIVE (a short crossing doesn't count);
 *   - wiggles (ripples) and hooks (a line turning back on itself), from
 *     `smoothness` (#416).
 */

export type P = { x: number; y: number };
export interface NBox { id: string; x0: number; y0: number; x1: number; y1: number; frame?: boolean }
export interface NEdge { id: string; s: string; t: string; pts: P[] }
export interface Geometry { nodes: NBox[]; edges: NEdge[] }

export const TOL = 5; // two strokes this close read as one line
export const SUBSTANTIVE = 30; // running together longer than this is an overlap
export const STEP = 2; // sampling step along each line
export const NODE_INSET = 3; // grace at a node's edge

export interface GeoScore {
  nodes: number;
  edges: number;
  edgeOverlapPairs: number;
  edgeOverlapLen: number;
  throughNodePairs: number;
  nodeOverlapPairs: number;
  /** The worst findings, by name, for a failure message. */
  worst: string[];
}

/** A polyline resampled every `step` along its length. */
export function resample(pts: P[], step = STEP): P[] {
  if (pts.length < 2) return pts.slice();
  const out: P[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    let d = step - carry;
    while (d <= L) {
      out.push({ x: a.x + ((b.x - a.x) * d) / L, y: a.y + ((b.y - a.y) * d) / L });
      d += step;
    }
    carry = L - (d - step);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function segDist(p: P, a: P, b: P): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const bbox = (pts: P[]) =>
  pts.reduce(
    (b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }),
    { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
  );

/**
 * Score one picture. Line pairs are compared both ways and the longer run
 * counts, so a short line lying along a long one is caught.
 */
export function scoreGeometry(g: Geometry, tol = TOL, substantive = SUBSTANTIVE): GeoScore {
  const { nodes, edges } = g;
  const worst: { what: string; v: number }[] = [];
  const eb = edges.map((e) => bbox(e.pts));

  const nearRun = (A: NEdge, bi: number) => {
    const B = edges[bi], bb = eb[bi];
    let near = 0;
    for (const p of A.pts) {
      if (p.x < bb.x0 - tol || p.x > bb.x1 + tol || p.y < bb.y0 - tol || p.y > bb.y1 + tol) continue;
      for (let k = 1; k < B.pts.length; k++) {
        if (segDist(p, B.pts[k - 1], B.pts[k]) <= tol) { near++; break; }
      }
    }
    return near;
  };

  let edgeOverlapPairs = 0, edgeOverlapLen = 0;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const A = eb[i], B = eb[j];
      if (A.x0 > B.x1 + tol || B.x0 > A.x1 + tol || A.y0 > B.y1 + tol || B.y0 > A.y1 + tol) continue;
      const len = Math.max(nearRun(edges[i], j), nearRun(edges[j], i)) * STEP;
      if (len > substantive) {
        edgeOverlapPairs++;
        edgeOverlapLen += len;
        worst.push({ what: `lines overlap for ${Math.round(len)}: ${edges[i].s}→${edges[i].t} / ${edges[j].s}→${edges[j].t}`, v: len });
      }
    }
  }

  let throughNodePairs = 0;
  for (const e of edges) {
    for (const n of nodes) {
      if (n.frame || n.id === e.s || n.id === e.t) continue;
      // Inside the node's oval: most nodes are drawn as ovals, and the box's
      // corners are empty, so a line clipping a corner is not hidden.
      const cx = (n.x0 + n.x1) / 2, cy = (n.y0 + n.y1) / 2;
      const a = (n.x1 - n.x0) / 2 - NODE_INSET, b = (n.y1 - n.y0) / 2 - NODE_INSET;
      if (a <= 0 || b <= 0) continue;
      const inside = e.pts.filter((p) => ((p.x - cx) / a) ** 2 + ((p.y - cy) / b) ** 2 < 1).length * STEP;
      if (inside >= 4) {
        throughNodePairs++;
        worst.push({ what: `${e.s}→${e.t} passes through ${n.id} (${inside})`, v: 1000 + inside });
      }
    }
  }

  const solid = nodes.filter((n) => !n.frame);
  let nodeOverlapPairs = 0;
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    const a = solid[i], b = solid[j];
    if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1) {
      nodeOverlapPairs++;
      worst.push({ what: `nodes overlap: ${a.id} / ${b.id}`, v: 2000 });
    }
  }

  worst.sort((a, b) => b.v - a.v);
  return {
    nodes: solid.length,
    edges: edges.length,
    edgeOverlapPairs,
    edgeOverlapLen: Math.round(edgeOverlapLen),
    throughNodePairs,
    nodeOverlapPairs,
    worst: worst.slice(0, 6).map((w) => w.what),
  };
}

/**
 * Smoothness of one line (#416). Turning is measured over a window of `win`
 * units either side of each sample, so pixel noise doesn't count; a stretch
 * turning one way counts once it has turned `minRunDeg` in all.
 *  - inflections: changes of the way the line turns (0: straight or one bend;
 *    1: an S). Reported, not held to a limit.
 *  - wiggles: bumps between two changes of direction shorter than
 *    `wiggleLen` units (ripples, as opposed to a long detour round a node).
 *  - ripple: the tallest such bump, in units.
 *  - hooks: one stretch turning back on itself by more than 150° within 150
 *    units (a loop or hairpin).
 */
export interface Smooth { inflections: number; wiggles: number; ripple: number; hooks: number }
export function smoothness(pts: P[], win = 8, minRunDeg = 3, trimEnds = 6, wiggleLen = 80): Smooth {
  const w = Math.max(1, Math.round(win / STEP));
  const t = Math.round(trimEnds / STEP);
  const ang = (a: P, b: P) => Math.atan2(b.y - a.y, b.x - a.x);
  const turns: number[] = [];
  for (let k = w + t; k < pts.length - w - t; k++) {
    let d = ang(pts[k], pts[k + w]) - ang(pts[k - w], pts[k]);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    turns.push(d);
  }
  type Run = { sign: number; from: number; to: number; turn: number };
  const runs: Run[] = [];
  const eps = (0.15 * Math.PI) / 180;
  turns.forEach((d, i) => {
    const sign = d > eps ? 1 : d < -eps ? -1 : 0;
    if (!sign) return;
    const last = runs[runs.length - 1];
    if (last && last.sign === sign) { last.to = i; last.turn += Math.abs(d) / w; }
    else runs.push({ sign, from: i, to: i, turn: Math.abs(d) / w });
  });
  const counted = runs.filter((r) => (r.turn * 180) / Math.PI >= minRunDeg);
  const merged: Run[] = [];
  for (const r of counted) {
    const last = merged[merged.length - 1];
    if (last && last.sign === r.sign) { last.to = r.to; last.turn += r.turn; }
    else merged.push({ ...r });
  }
  const inflections = Math.max(0, merged.length - 1);
  const hooks = merged.filter((r) => (r.turn * 180) / Math.PI > 150 && (r.to - r.from) * STEP < 150).length;
  let ripple = 0, wiggles = 0;
  for (const r of merged.slice(1, -1)) {
    if ((r.to - r.from) * STEP >= wiggleLen) continue;
    const a = pts[r.from + w + t], b = pts[r.to + w + t];
    const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let bulge = 0;
    for (let k = r.from + w + t; k <= r.to + w + t; k++) {
      const p = pts[k];
      bulge = Math.max(bulge, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L);
    }
    if (bulge > 0.5) { wiggles++; ripple = Math.max(ripple, bulge); }
  }
  return { inflections, wiggles, ripple: Math.round(ripple * 10) / 10, hooks };
}

/** Smoothness over all lines: total wiggles, hooked lines, and the worst by name. */
export function smoothnessOf(edges: NEdge[]) {
  let wiggles = 0, hooks = 0, maxInflections = 0;
  const worst: string[] = [];
  for (const e of edges) {
    const s = smoothness(e.pts);
    maxInflections = Math.max(maxInflections, s.inflections);
    wiggles += s.wiggles;
    hooks += s.hooks;
    if (s.hooks) worst.push(`${e.s}→${e.t} hooks back on itself`);
    if (s.wiggles) worst.push(`${e.s}→${e.t} has ${s.wiggles} wiggles (ripple ${s.ripple})`);
  }
  return { wiggles, hooks, maxInflections, worst: worst.slice(0, 6) };
}

// ---------------------------------------------------------------------------
// The CI ratchet (docs/testing-coverage/nothing-hidden-baseline.json)

/** One measurement: a model, a view and a layout. */
export interface Measured {
  /** Lines and (non-frame) nodes measured: a guard against a view that stops drawing. */
  edges: number;
  nodes: number;
  throughNodePairs: number;
  nodeOverlapPairs: number;
  edgeOverlapPairs: number;
  edgeOverlapLen: number;
  wiggles: number;
  hooks: number;
  /** Like show_graph only: show_graph's own picture's line-on-line pairs. */
  showGraphOverlapPairs?: number;
}

/**
 * How much overlap length may move without counting: the canvas is read
 * through the screen, so a length can shift by a sample or two between runs.
 */
export const LEN_SLACK = 12;

/**
 * Compare a run with the baseline. Failures break the test; improvements are
 * reported so the baseline can be lowered in the same pull request.
 */
export function ratchet(
  measured: Record<string, Measured>,
  baseline: Record<string, Measured>,
): { failures: string[]; improvements: string[] } {
  const failures: string[] = [];
  const improvements: string[] = [];
  for (const [key, m] of Object.entries(measured)) {
    if (m.throughNodePairs > 0) failures.push(`${key}: ${m.throughNodePairs} line(s) through a node (must be 0)`);
    if (m.nodeOverlapPairs > 0) failures.push(`${key}: ${m.nodeOverlapPairs} pair(s) of nodes on each other (must be 0)`);
    if (m.showGraphOverlapPairs !== undefined && m.edgeOverlapPairs > m.showGraphOverlapPairs) {
      failures.push(
        `${key}: ${m.edgeOverlapPairs} pairs of lines on each other, more than show_graph's own ${m.showGraphOverlapPairs}`,
      );
    }
    const b = baseline[key];
    if (!b) {
      failures.push(`${key}: not in the baseline (a new view or layout); regenerate the baseline`);
      continue;
    }
    if (m.edges !== b.edges || m.nodes !== b.nodes) {
      failures.push(
        `${key}: measured ${m.nodes} nodes and ${m.edges} lines, the baseline has ${b.nodes} and ${b.edges}; ` +
          "if the model changed on purpose, regenerate the baseline",
      );
    }
    const counts: [keyof Measured, string, number][] = [
      ["edgeOverlapPairs", "pairs of lines on each other", 0],
      ["edgeOverlapLen", "length of lines on each other", LEN_SLACK],
      ["wiggles", "wiggles", 0],
      ["hooks", "hooks", 0],
    ];
    for (const [k, what, slack] of counts) {
      const now = m[k] as number, was = b[k] as number;
      if (now > was + slack) failures.push(`${key}: ${what} went up from ${was} to ${now}`);
      else if (now < was - slack) improvements.push(`${key}: ${what} ${was} → ${now}`);
    }
  }
  for (const key of Object.keys(baseline)) {
    if (!(key in measured)) failures.push(`${key}: in the baseline but not measured; regenerate the baseline`);
  }
  return { failures, improvements };
}
