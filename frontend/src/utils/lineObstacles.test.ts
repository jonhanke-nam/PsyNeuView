/**
 * In Force and Radial a line never passes behind a frame it doesn't belong to
 * (#967, design principle 3). On EGO, Force drew CONTEXT [BIAS] → CONTEXT
 * [NORMALIZED] straight across the memory composition's frame. Each line is
 * routed as the canvas routes it (ProjectionEdge: the router, with
 * lineObstacles' boxes), from its source's edge to its target's, and checked
 * against every frame neither end is in.
 */
import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { laidOut } from "./__fixtures__/referenceGraphs";
import { sizeOf } from "./ioRows";
import { useModelStore } from "@/stores/modelStore";
import { routeWaypoints, type Pt, type Rect } from "./edgeRouter";
import { insideFrame, lineObstacles, type LookupNode } from "./lineObstacles";
import { ROUTER_CLEARANCE } from "@/stores/lineNodeGapStore";

/** The laid-out nodes as React Flow's lookup holds them: absolute, measured. */
function lookupOf(nodes: Node[]): Map<string, LookupNode> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const abs = (n: Node): Pt => {
    const p = n.parentId && byId.get(n.parentId) ? abs(byId.get(n.parentId)!) : { x: 0, y: 0 };
    return { x: p.x + n.position.x, y: p.y + n.position.y };
  };
  const shown = nodes.filter((n) => !n.hidden && (n.type === "mechanismNode" || n.type === "compositionNode"));
  return new Map(
    shown.map((n) => {
      const s = sizeOf(n);
      return [n.id, { type: n.type, parentId: n.parentId, internals: { positionAbsolute: abs(n) }, measured: { width: s.w, height: s.h } }];
    }),
  );
}

const boxOf = (n: LookupNode): Rect => ({ ...n.internals!.positionAbsolute!, w: n.measured!.width!, h: n.measured!.height! });
const centre = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const inside = (p: Pt, r: Rect, by = 0) => p.x > r.x + by && p.x < r.x + r.w - by && p.y > r.y + by && p.y < r.y + r.h - by;

/** Where the line from `r`'s centre towards `to` leaves `r`. */
function leave(r: Rect, to: Pt): Pt {
  const c = centre(r);
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (inside({ x: c.x + (to.x - c.x) * m, y: c.y + (to.y - c.y) * m }, r)) lo = m;
    else hi = m;
  }
  return { x: c.x + (to.x - c.x) * hi, y: c.y + (to.y - c.y) * hi };
}

/** "S → T behind FRAME" for each line drawn across a frame it doesn't belong to. */
function linesBehindFrames(name: string, style: "force" | "radial", nested: "open" | "inset", foreignFrames: boolean): string[] {
  const lookup = lookupOf(laidOut(name, style, { nested }));
  const frames = [...lookup].filter(([, n]) => n.type === "compositionNode");
  const out: string[] = [];
  for (const e of useModelStore.getState().edges) {
    const [sn, tn] = [lookup.get(e.source), lookup.get(e.target)];
    if (!sn || !tn || e.source === e.target) continue;
    const [sb, tb] = [boxOf(sn), boxOf(tn)];
    const [s, t] = [leave(sb, centre(tb)), leave(tb, centre(sb))];
    const course = [s, ...routeWaypoints(s, t, lineObstacles(lookup, e.source, e.target, { foreignFrames }), { margin: ROUTER_CLEARANCE }), t];
    for (const [fid, f] of frames) {
      if (insideFrame(lookup, e.source, fid) || insideFrame(lookup, e.target, fid)) continue;
      const r = boxOf(f);
      const behind = course.slice(1).some((q, i) => {
        const p = course[i];
        for (let k = 0; k <= 50; k++) if (inside({ x: p.x + ((q.x - p.x) * k) / 50, y: p.y + ((q.y - p.y) * k) / 50 }, r, 1)) return true;
        return false;
      });
      if (behind) out.push(`${e.source} → ${e.target} behind ${fid}`);
    }
  }
  return out;
}

describe("Force and Radial route lines around frames they don't belong to (#967)", () => {
  it("EGO in Force draws a line across the memory frame when frames aren't obstacles", () => {
    expect(linesBehindFrames("Giallanza2024_ego_study2", "force", "open", false)).not.toEqual([]);
  });

  for (const style of ["force", "radial"] as const) {
    for (const nested of ["open", "inset"] as const) {
      it(`EGO, ${nested}: ${style}`, () => {
        expect(linesBehindFrames("Giallanza2024_ego_study2", style, nested, true)).toEqual([]);
      });
    }
  }

  it("keeps a frame out of the obstacles of a line with an end inside it, at any depth", () => {
    const at = (x: number, parentId?: string, type = "mechanismNode"): LookupNode => ({
      type, parentId, internals: { positionAbsolute: { x, y: 0 } }, measured: { width: 10, height: 10 },
    });
    const lookup = new Map<string, LookupNode>([
      ["Outer", at(0, undefined, "compositionNode")],
      ["Inner", at(0, "Outer", "compositionNode")],
      ["A", at(100, "Inner")],
      ["B", at(200)],
      ["C", at(300)],
    ]);
    expect(lineObstacles(lookup, "A", "B", { foreignFrames: true })).toHaveLength(1); // C
    expect(lineObstacles(lookup, "B", "C", { foreignFrames: true })).toHaveLength(3); // A and both frames
    expect(lineObstacles(lookup, "B", "C")).toHaveLength(1); // A only, as before #967
  });
});
