/**
 * No node outside a composition is drawn inside its frame, in any style (#916).
 *
 * Radial spaced its rings for nodes, not for a frame: on EGO the outer model's
 * nodes (STATE, PREDICTION, LOSS, CONTEXT…) landed inside the memory
 * composition's frame, where they looked like its members. Checked on every
 * reference model with a nested composition, opened in place and inset, in
 * every automatic style.
 */
import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { laidOut, REFERENCE_MODELS, referenceGraph } from "./__fixtures__/referenceGraphs";
import { sizeOf } from "./ioRows";

const NESTED_MODELS = REFERENCE_MODELS.filter((name) =>
  (referenceGraph(name).compositions as { nodes: { kind?: string }[] }[]).some((c) => c.nodes.some((n) => n.kind === "composition")),
);
const label = (n: Node) => (n.data as { label?: string }).label ?? n.id;

/** "NODE over FRAME" for each node drawn over a frame it isn't in. */
function nodesOverFrames(nodes: Node[]): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const abs = (n: Node): { x: number; y: number } => {
    const p = n.parentId && byId.get(n.parentId) ? abs(byId.get(n.parentId)!) : { x: 0, y: 0 };
    return { x: p.x + n.position.x, y: p.y + n.position.y };
  };
  const within = (id: string | undefined, frame: string) => {
    for (let c = id, i = 0; c && i < 50; c = byId.get(c)?.parentId, i++) if (c === frame) return true;
    return false;
  };
  const shown = nodes.filter((n) => !n.hidden && (n.type === "mechanismNode" || n.type === "compositionNode"));
  const out: string[] = [];
  for (const f of shown.filter((n) => n.type === "compositionNode")) {
    const [fa, fs] = [abs(f), sizeOf(f)];
    for (const n of shown) {
      if (within(n.id, f.id) || within(f.id, n.id)) continue;
      const [a, s] = [abs(n), sizeOf(n)];
      if (a.x < fa.x + fs.w && fa.x < a.x + s.w && a.y < fa.y + fs.h && fa.y < a.y + s.h) out.push(`${label(n)} over ${label(f)}`);
    }
  }
  return out;
}

describe("nothing outside a frame is drawn inside it (#916)", () => {
  it("there is a nested reference model to check", () => {
    expect(NESTED_MODELS).toContain("Giallanza2024_ego_study2");
  });

  for (const name of NESTED_MODELS) {
    for (const nested of ["open", "inset"] as const) {
      it.each(["layered", "radial", "force", "showgraph"] as const)(`${name}, ${nested}: %s`, (style) => {
        const nodes = laidOut(name, style, { nested });
        expect(nodes.some((n) => n.type === "compositionNode" && !n.hidden), "a frame is drawn").toBe(true);
        expect(nodesOverFrames(nodes)).toEqual([]);
      });
    }
  }
});
