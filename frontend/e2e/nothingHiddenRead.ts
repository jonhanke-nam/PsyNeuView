/**
 * Read the canvas as drawn, and show_graph's own picture, as geometry for the
 * "nothing hidden" score (#389; src/utils/nothingHidden.ts).
 */
import type { Page } from "@playwright/test";
import type { Graphviz } from "@hpcc-js/wasm-graphviz";
import { placementFromGraphviz, sampleCourse } from "../src/utils/showGraphLayout";
import { releaseLoopOutputs } from "../src/utils/loopRows";
import { resample, STEP, type Geometry } from "../src/utils/nothingHidden";

/** The canvas's nodes and lines, in flow units (the lines' own coordinates), so zoom doesn't matter. */
export async function readGeometry(page: Page): Promise<Geometry> {
  return page.getByTestId("graph-canvas").evaluate((canvas, STEP) => {
    const anyPath = canvas.querySelector("path.react-flow__edge-path") as SVGPathElement | null;
    const inv = anyPath?.getScreenCTM()?.inverse();
    const toFlow = (x: number, y: number) => (inv ? new DOMPoint(x, y).matrixTransform(inv) : new DOMPoint(x, y));
    const nodes: { id: string; x0: number; y0: number; x1: number; y1: number; frame: boolean; shape?: string }[] = [];
    canvas.querySelectorAll(".react-flow__node").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).visibility === "hidden") return;
      const a = toFlow(r.left, r.top), b = toFlow(r.right, r.bottom);
      nodes.push({
        id: el.getAttribute("data-id") ?? "",
        x0: a.x, y0: a.y, x1: b.x, y1: b.y,
        frame: el.classList.contains("react-flow__node-compositionNode"),
        // #572: a learned projection's diamond is measured by its own outline.
        ...(el.classList.contains("react-flow__node-learnedProjectionNode") ? { shape: "diamond" } : {}),
      });
    });
    const ids = new Set(nodes.map((n) => n.id));
    const edges: { id: string; s: string; t: string; pts: { x: number; y: number }[]; d: string; len: number }[] = [];
    canvas.querySelectorAll(".react-flow__edge").forEach((g) => {
      const path = g.querySelector("path.react-flow__edge-path") as SVGPathElement | null;
      if (!path) return;
      const cs = getComputedStyle(path);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return;
      let total = 0;
      try { total = path.getTotalLength(); } catch { return; }
      if (!total) return;
      // React Flow labels each line "Edge from <source> to <target>". A node's
      // name can contain " to " itself: split where both halves name a node.
      const label = /^Edge from (.*)$/.exec(g.getAttribute("aria-label") ?? "")?.[1] ?? "";
      let ends: [string, string] | null = null;
      for (let at = label.indexOf(" to "); at >= 0; at = label.indexOf(" to ", at + 1)) {
        const s = label.slice(0, at), t = label.slice(at + 4);
        if (ids.has(s) && ids.has(t)) { ends = [s, t]; break; }
        if (!ends) ends = [s, t];
      }
      const pts: { x: number; y: number }[] = [];
      for (let l = 0; l < total; l += STEP) { const q = path.getPointAtLength(l); pts.push({ x: q.x, y: q.y }); }
      const q = path.getPointAtLength(total);
      pts.push({ x: q.x, y: q.y });
      // #597: the course as drawn, for its length and control points.
      edges.push({ id: g.getAttribute("data-id") ?? "", s: ends?.[0] ?? "", t: ends?.[1] ?? "", pts, d: path.getAttribute("d") ?? "", len: total });
    });
    // #508: each line's name as drawn, when it shows, and each scheduling
    // condition's badge (shown when Settings shows scheduling arrows).
    const labels: { id: string; x0: number; y0: number; x1: number; y1: number }[] = [];
    canvas.querySelectorAll('[data-testid="line-name"], [data-testid="gsc-edge-badge"]').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const a = toFlow(r.left, r.top), b = toFlow(r.right, r.bottom);
      labels.push({ id: el.getAttribute("data-edge-id") ?? "", x0: a.x, y0: a.y, x1: b.x, y1: b.y });
    });
    return { nodes, edges, labels };
  }, STEP);
}

/**
 * show_graph's own picture, laid out by Graphviz from a description the app
 * fetched (in points), and how many of `names` it draws.
 */
export function showGraphGeometry(gv: Graphviz, dot: string, names: Set<string>): { geo: Geometry; hits: number } {
  // As the canvas lays it out: a loop's nodes on rows of their own (#860).
  const pl = placementFromGraphviz(JSON.parse(gv.layout(releaseLoopOutputs(dot), "json", "dot")), "");
  const geo: Geometry = {
    nodes: [...pl.nodes].map(([id, n]) => ({ id, x0: n.x - n.w / 2, y0: n.y - n.h / 2, x1: n.x + n.w / 2, y1: n.y + n.h / 2 })),
    edges: pl.edges
      .filter((e) => e.tail !== e.head)
      .map((e, i) => ({ id: String(i), s: e.tail, t: e.head, pts: resample(sampleCourse(e.spline, e.tip)) })),
  };
  return { geo, hits: [...names].filter((n) => pl.nodes.has(n)).length };
}
