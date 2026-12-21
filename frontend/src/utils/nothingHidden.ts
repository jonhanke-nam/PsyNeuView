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
 *     connect to (composition frames are left out: lines enter them on purpose),
 *     or inside the diamond of a projection that learns, drawn with learning
 *     shown (#572): a node like any other, measured by its own outline, as
 *     its long, thin tips leave most of its box's oval empty;
 *   - lines near nodes (#525): a line within the gap (Settings ▸ Appearance ▸
 *     Gap between lines and other nodes, 8 by default) of the outline of a
 *     node it doesn't connect to; a node a line's end sits on is one it connects;
 *   - nodes on nodes: node boxes (not frames) that intersect;
 *   - lines on lines: pairs of lines running within TOL of each other for
 *     longer than SUBSTANTIVE (a short crossing doesn't count);
 *   - line ends sharing a point (#587): two lines' ends on the same node
 *     within TOL of each other, where a reader sees one end, not two
 *     (principle 3, #388/#403);
 *   - wiggles (ripples) and hooks (a line turning back on itself), from
 *     `smoothness` in curveSmoothness.ts (#416);
 *   - with Line names on (#508), names on names and names on nodes: line-name
 *     boxes that intersect each other, or a node's box (not a frame's).
 */

import { resample, smoothness } from "./curveSmoothness";
import { gapTo, outlineOf } from "./clearCourses";
import { DEFAULT_LINE_NODE_GAP } from "@/stores/lineNodeGapStore";
import { controlPointsOf, lengthOf } from "./routeScore";

export { resample };

export type P = { x: number; y: number };
/** A node's box; `shape` "diamond" for a learned projection's diamond (#572), measured by its own outline. */
export interface NBox { id: string; x0: number; y0: number; x1: number; y1: number; frame?: boolean; shape?: string }
/** A line: `d` and `len` are its SVG path and drawn length, when read off the canvas (#597). */
export interface NEdge { id: string; s: string; t: string; pts: P[]; d?: string; len?: number }
/** A line's name as drawn, by its line's id. */
export interface LBox { id: string; x0: number; y0: number; x1: number; y1: number }
export interface Geometry { nodes: NBox[]; edges: NEdge[]; labels?: LBox[] }

export const TOL = 5; // two strokes this close read as one line
export const SUBSTANTIVE = 30; // running together longer than this is an overlap
export const STEP = 2; // sampling step along each line
export const NODE_INSET = 3; // grace at a node's edge
/** Read through the screen, a line this much inside the gap still keeps it (#525). */
export const GAP_SLACK = 0.75;

export interface GeoScore {
  nodes: number;
  edges: number;
  edgeOverlapPairs: number;
  edgeOverlapLen: number;
  throughNodePairs: number;
  /** Lines within the gap of a node they don't connect (#525). */
  nearNodePairs: number;
  nodeOverlapPairs: number;
  /** Pairs of line ends on one node within TOL of each other (#587). */
  sharedEndPairs: number;
  /** Line names drawn (#508). */
  names: number;
  /** Pairs of line names on each other. */
  nameNamePairs: number;
  /** Line names on nodes (a name and a node, each pair). */
  nameNodePairs: number;
  /** Each pair of lines on lines, by their ends ("A→B / C→D", the two sorted). */
  overlapPairs: string[];
  /** The worst findings, by name, for a failure message. */
  worst: string[];
}

/** A pair of lines named by their ends, the same whichever comes first. */
export const pairName = (a: NEdge, b: NEdge) => [`${a.s}→${a.t}`, `${b.s}→${b.t}`].sort().join(" / ");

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
export function scoreGeometry(g: Geometry, tol = TOL, substantive = SUBSTANTIVE, gap = DEFAULT_LINE_NODE_GAP): GeoScore {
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
  const overlapPairs: string[] = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const A = eb[i], B = eb[j];
      if (A.x0 > B.x1 + tol || B.x0 > A.x1 + tol || A.y0 > B.y1 + tol || B.y0 > A.y1 + tol) continue;
      const len = Math.max(nearRun(edges[i], j), nearRun(edges[j], i)) * STEP;
      if (len > substantive) {
        edgeOverlapPairs++;
        edgeOverlapLen += len;
        overlapPairs.push(pairName(edges[i], edges[j]));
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
      const diamond = n.shape === "diamond";
      const inside = e.pts.filter((p) =>
        diamond ? Math.abs(p.x - cx) / a + Math.abs(p.y - cy) / b < 1 : ((p.x - cx) / a) ** 2 + ((p.y - cy) / b) ** 2 < 1,
      ).length * STEP;
      if (inside >= 4) {
        throughNodePairs++;
        worst.push({ what: `${e.s}→${e.t} passes through ${n.id} (${inside})`, v: 1000 + inside });
      }
    }
  }

  // #525: within the gap of a node the line doesn't connect. A node one of
  // the line's ends sits on is one it connects (a line drawn to a member
  // inside a frame is labelled with the frame).
  let nearNodePairs = 0;
  if (gap > 0) {
    for (const e of edges) {
      if (e.pts.length < 2) continue;
      const first = e.pts[0], last = e.pts[e.pts.length - 1];
      for (const n of nodes) {
        if (n.frame || n.id === e.s || n.id === e.t) continue;
        const o = outlineOf({ id: n.id, x: n.x0, y: n.y0, w: n.x1 - n.x0, h: n.y1 - n.y0, ...(n.shape === "diamond" ? { shape: "diamond" as const } : {}) });
        if (gapTo(first, o, NODE_INSET + 2) <= NODE_INSET + 2 || gapTo(last, o, NODE_INSET + 2) <= NODE_INSET + 2) continue;
        let near = 0, least = Infinity;
        for (const p of e.pts) {
          const d = gapTo(p, o, gap);
          if (d < gap - GAP_SLACK) { near++; least = Math.min(least, d); }
        }
        if (near * STEP >= 4) {
          nearNodePairs++;
          worst.push({ what: `${e.s}→${e.t} passes ${least.toFixed(1)} from ${n.id} (gap ${gap})`, v: 800 + near });
        }
      }
    }
  }

  // #587: line ends on one node that sit on one point. Each line has an end
  // on the node it leaves and on the node it reaches; a self-loop's two ends
  // are both on its node.
  let sharedEndPairs = 0;
  const endsOn = new Map<string, { p: P; line: NEdge }[]>();
  for (const e of edges) {
    if (e.pts.length < 2) continue;
    for (const [node, p] of [[e.s, e.pts[0]], [e.t, e.pts[e.pts.length - 1]]] as const) {
      if (!node) continue;
      (endsOn.get(node) ?? endsOn.set(node, []).get(node)!).push({ p, line: e });
    }
  }
  for (const [node, ends] of endsOn) {
    for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
      const d = Math.hypot(ends[i].p.x - ends[j].p.x, ends[i].p.y - ends[j].p.y);
      if (d < tol) {
        sharedEndPairs++;
        worst.push({ what: `two line ends share a point on ${node} (${d.toFixed(1)} apart): ${ends[i].line.s}→${ends[i].line.t} / ${ends[j].line.s}→${ends[j].line.t}`, v: 600 });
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

  // #508: names on names, and names on nodes. More than a unit each way, so
  // two names that merely touch don't count.
  const cross = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 1;
  const names = g.labels ?? [];
  const lineOf = new Map(edges.map((e) => [e.id, `${e.s}→${e.t}`]));
  const nameOf = (l: LBox) => lineOf.get(l.id) ?? l.id;
  let nameNamePairs = 0, nameNodePairs = 0;
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (cross(names[i], names[j])) {
        nameNamePairs++;
        worst.push({ what: `line names overlap: ${nameOf(names[i])} / ${nameOf(names[j])}`, v: 500 });
      }
    }
    for (const n of solid) {
      if (cross(names[i], n)) {
        nameNodePairs++;
        worst.push({ what: `the name of ${nameOf(names[i])} covers ${n.id}`, v: 1500 });
      }
    }
  }

  worst.sort((a, b) => b.v - a.v);
  return {
    names: names.length,
    nameNamePairs,
    nameNodePairs,
    nodes: solid.length,
    edges: edges.length,
    edgeOverlapPairs,
    edgeOverlapLen: Math.round(edgeOverlapLen),
    throughNodePairs,
    nearNodePairs,
    nodeOverlapPairs,
    sharedEndPairs,
    overlapPairs,
    worst: worst.slice(0, 6).map((w) => w.what),
  };
}

/**
 * Smoothness over all lines: total wiggles, hooked lines, and the worst by
 * name. Self-loops are left out: they turn back on themselves by design (#425),
 * as edge-smoothness.spec.ts leaves them out too. They still count for lines on
 * lines and lines through nodes.
 */
export function smoothnessOf(edges: NEdge[]) {
  let wiggles = 0, hooks = 0, maxInflections = 0;
  const worst: string[] = [];
  for (const e of edges) {
    if (e.s && e.s === e.t) continue;
    const s = smoothness(e.pts);
    maxInflections = Math.max(maxInflections, s.changes);
    wiggles += s.wiggles;
    hooks += s.hooks;
    if (s.hooks) worst.push(`${e.s}→${e.t} hooks back on itself`);
    if (s.wiggles) worst.push(`${e.s}→${e.t} has ${s.wiggles} wiggles (ripple ${s.ripple})`);
  }
  return { wiggles, hooks, maxInflections, worst: worst.slice(0, 6) };
}

/**
 * #597: the lines' total length and total control points, goals 2 and 3 of
 * the routing order (utils/routeScore.ts), from each line as drawn: its
 * length along the path, and the points its path is drawn through between
 * its ends. A line read without its path is measured along its samples.
 */
export function courseTotals(edges: NEdge[]): { lineLength: number; controlPoints: number } {
  let lineLength = 0, controlPoints = 0;
  for (const e of edges) {
    lineLength += e.len ?? lengthOf(e.pts);
    if (e.d) controlPoints += controlPointsOf(e.d);
  }
  return { lineLength: Math.round(lineLength), controlPoints };
}

/**
 * #967: "S→T behind FRAME" for each line that runs across a composition's
 * frame it doesn't belong to, where the frame hides it. A line belongs to a
 * frame when either end is the frame or a node drawn inside it (an outside
 * node is never drawn over a frame, #916, so a node inside the frame's box is
 * its member). It counts when more than SUBSTANTIVE of its course runs
 * further than NODE_INSET inside the frame's edge.
 */
export function linesBehindFrames(g: Geometry): string[] {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const inside = (p: P, b: NBox, by: number) => p.x > b.x0 + by && p.x < b.x1 - by && p.y > b.y0 + by && p.y < b.y1 - by;
  const centre = (b: NBox): P => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
  const out: string[] = [];
  for (const f of g.nodes.filter((n) => n.frame)) {
    for (const e of g.edges) {
      const belongs = [e.s, e.t].some((id) => {
        const n = byId.get(id);
        return id === f.id || (!!n && inside(centre(n), f, 0));
      });
      if (belongs) continue;
      if (e.pts.filter((p) => inside(p, f, NODE_INSET)).length * STEP > SUBSTANTIVE) out.push(`${e.s}→${e.t} behind ${f.id}`);
    }
  }
  return out;
}

/**
 * Map show_graph's picture (points) onto the canvas's scale (flow units), by
 * fitting each axis from the centres of the nodes both draw (least squares),
 * so the two are scored in one unit: Like show_graph's canvas is show_graph's
 * layout scaled, and an overlap's length, or a near-miss's gap, scales with it.
 * Returns the picture unchanged when fewer than two nodes match on an axis.
 */
export function fitToCanvas(sg: Geometry, canvas: Geometry): Geometry {
  const at = new Map(canvas.nodes.filter((n) => !n.frame).map((n) => [n.id, n]));
  const pairs = sg.nodes.flatMap((n) => {
    const c = at.get(n.id);
    return c ? [[(n.x0 + n.x1) / 2, (n.y0 + n.y1) / 2, (c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]] : [];
  });
  const fit = (u: number[], v: number[]) => {
    const k = u.length, mu = u.reduce((a, b) => a + b, 0) / k, mv = v.reduce((a, b) => a + b, 0) / k;
    let suv = 0, suu = 0;
    for (let i = 0; i < k; i++) { suv += (u[i] - mu) * (v[i] - mv); suu += (u[i] - mu) ** 2; }
    return suu > 1e-9 ? { a: suv / suu, b: mv - (suv / suu) * mu } : null;
  };
  const fx = fit(pairs.map((p) => p[0]), pairs.map((p) => p[2]));
  const fy = fit(pairs.map((p) => p[1]), pairs.map((p) => p[3]));
  if (pairs.length < 2 || !fx || !fy) return sg;
  // Each axis on its own scale, as the canvas maps show_graph's layout.
  const ax = fx.a, ay = fy.a, bx = fx.b, by = fy.b;
  const X = (x: number) => ax * x + bx, Y = (y: number) => ay * y + by;
  return {
    nodes: sg.nodes.map((n) => ({
      ...n,
      x0: Math.min(X(n.x0), X(n.x1)), x1: Math.max(X(n.x0), X(n.x1)),
      y0: Math.min(Y(n.y0), Y(n.y1)), y1: Math.max(Y(n.y0), Y(n.y1)),
    })),
    edges: sg.edges.map((e) => ({ ...e, pts: resample(e.pts.map((p) => ({ x: X(p.x), y: Y(p.y) }))) })),
  };
}

// ---------------------------------------------------------------------------
// The CI ratchet (docs/testing-coverage/nothing-hidden-baseline.json)

/** One measurement: a model, a view and a layout. */
export interface Measured {
  /** Lines and (non-frame) nodes measured: a guard against a view that stops drawing. */
  edges: number;
  nodes: number;
  throughNodePairs: number;
  /** Lines within the gap of a node they don't connect (#525): must be 0. */
  nearNodePairs?: number;
  nodeOverlapPairs: number;
  /**
   * Pairs of line ends sharing a point on a node (#587): must be 0, or in
   * Like show_graph no more than show_graph's own picture has.
   */
  sharedEndPairs?: number;
  edgeOverlapPairs: number;
  edgeOverlapLen: number;
  wiggles: number;
  hooks: number;
  /** #597: the lines' total length (flow units) and total control points: may not go up. */
  lineLength?: number;
  controlPoints?: number;
  /** Line names drawn, with Line names on (#508). */
  names?: number;
  /** Pairs of line names on each other: may not go up. */
  nameNamePairs?: number;
  /** Line names on nodes: must be 0. */
  nameNodePairs?: number;
  /**
   * Like show_graph only: show_graph's own picture's lines on lines, scored at
   * the canvas's scale (`fitToCanvas`) and twice the tolerance.
   */
  showGraphOverlapPairs?: number;
  showGraphOverlapLen?: number;
  /** Like show_graph only: show_graph's own picture's line ends sharing a point. */
  showGraphSharedEndPairs?: number;
  /**
   * Like show_graph only: pairs of lines on lines that show_graph's own
   * picture doesn't have, even at twice the tolerance (`addedOverlaps`).
   * Must be 0: the canvas may inherit show_graph's overlaps, not add its own.
   */
  showGraphAdded?: string[];
}

/**
 * The canvas's pairs of lines on lines that show_graph's own picture doesn't
 * have. show_graph's are scored at twice the tolerance (pass
 * `scoreGeometry(fitToCanvas(sg, canvas), 2 * TOL).overlapPairs`), so a pair
 * that sits a pixel either side of the tolerance in the two pictures isn't
 * counted as added. Pairs are matched by name, each used once.
 */
export function addedOverlaps(canvasPairs: string[], showGraphLoosePairs: string[]): string[] {
  const left = [...showGraphLoosePairs];
  return canvasPairs.filter((p) => {
    const i = left.indexOf(p);
    if (i < 0) return true;
    left.splice(i, 1);
    return false;
  });
}

/**
 * How much overlap length may move without counting: the canvas is read
 * through the screen, so a length can shift by a sample or two between runs.
 */
export const LEN_SLACK = 12;

/**
 * How much the lines' total length may move without counting (#597): read
 * through the screen, a few units a line; the larger of LEN_SLACK and half a
 * per cent of the total.
 */
export const lineLengthSlack = (total: number) => Math.max(LEN_SLACK, Math.round(total * 0.005));

/**
 * Compare a run with the baseline. Failures break the test; improvements are
 * reported so the baseline can be lowered in the same pull request.
 */
export function ratchet(
  measured: Record<string, Measured>,
  baseline: Record<string, Measured>,
  /**
   * Measurements whose layout isn't the same from run to run: held to the
   * rules that need no baseline (nothing through a node, no nodes on nodes,
   * nothing show_graph keeps apart), but not to their baseline counts.
   */
  unsteady: ReadonlySet<string> = new Set(),
): { failures: string[]; improvements: string[] } {
  const failures: string[] = [];
  const improvements: string[] = [];
  for (const [key, m] of Object.entries(measured)) {
    if (m.throughNodePairs > 0) failures.push(`${key}: ${m.throughNodePairs} line(s) through a node (must be 0)`);
    if ((m.nearNodePairs ?? 0) > 0) failures.push(`${key}: ${m.nearNodePairs} line(s) within the gap of a node they don't connect (must be 0)`);
    if (m.nodeOverlapPairs > 0) failures.push(`${key}: ${m.nodeOverlapPairs} pair(s) of nodes on each other (must be 0)`);
    // #587: no two line ends on one point, beyond what show_graph's own
    // picture has (Like show_graph draws show_graph's courses).
    if ((m.sharedEndPairs ?? 0) > (m.showGraphSharedEndPairs ?? 0)) {
      failures.push(
        `${key}: ${m.sharedEndPairs} pair(s) of line ends sharing a point on a node (must be 0` +
          (m.showGraphSharedEndPairs ? `, or no more than show_graph's own ${m.showGraphSharedEndPairs}` : "") + ")",
      );
    }
    if ((m.nameNodePairs ?? 0) > 0) failures.push(`${key}: ${m.nameNodePairs} line name(s) on a node (must be 0)`);
    if (m.showGraphAdded?.length) {
      failures.push(`${key}: lines on each other that show_graph's own picture keeps apart: ${m.showGraphAdded.join("; ")}`);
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
    if (b.names !== undefined && m.names !== b.names) {
      failures.push(`${key}: measured ${m.names ?? 0} line names, the baseline has ${b.names}; regenerate the baseline if that's on purpose`);
    }
    if (unsteady.has(key)) continue;
    // In Like show_graph, drawing show_graph's own overlaps is never a
    // regression: whether to separate them is a decision still open (#389).
    const counts: [keyof Measured, string, number, number | undefined][] = [
      ["edgeOverlapPairs", "pairs of lines on each other", 0, m.showGraphOverlapPairs],
      ["edgeOverlapLen", "length of lines on each other", LEN_SLACK, m.showGraphOverlapLen],
      ["wiggles", "wiggles", 0, undefined],
      ["hooks", "hooks", 0, undefined],
      ["nameNamePairs", "pairs of line names on each other", 0, undefined],
      // #597: longer or bendier lines fail too, as overlaps do.
      ["lineLength", "total line length", lineLengthSlack(b.lineLength ?? 0), undefined],
      ["controlPoints", "total control points", 0, undefined],
    ];
    for (const [k, what, slack, showGraphs] of counts) {
      // A measure the baseline doesn't have yet is reported, not held.
      if (b[k] === undefined && (k === "lineLength" || k === "controlPoints")) continue;
      const now = (m[k] as number | undefined) ?? 0, was = (b[k] as number | undefined) ?? 0;
      const allowed = Math.max(was, showGraphs ?? 0);
      if (now > allowed + slack) {
        failures.push(
          `${key}: ${what} went up from ${was} to ${now}` + (showGraphs !== undefined ? ` (show_graph's own: ${showGraphs})` : ""),
        );
      } else if (now < was - slack) improvements.push(`${key}: ${what} ${was} → ${now}`);
    }
  }
  for (const key of Object.keys(baseline)) {
    if (!(key in measured)) failures.push(`${key}: in the baseline but not measured; regenerate the baseline`);
  }
  return { failures, improvements };
}
