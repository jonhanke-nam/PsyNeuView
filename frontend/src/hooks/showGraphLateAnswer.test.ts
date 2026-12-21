/**
 * show_graph's answer can land seconds after it was asked for (#501). One
 * that lands after the switch to Custom leaves the custom layout alone (#913).
 *
 * CI's show-graph-shapes.spec.ts (run 50700120793, and on devel) found
 * Montague's Learning Mechanism under the learned projection's diamond in
 * Custom, right after Like show_graph. The trace shows every node at its saved
 * place and the diamond at a place of show_graph's: the late answer was laid
 * over the custom layout, keeping only the nodes the switch had placed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "@xyflow/react";

let answer: (() => void) | null = null;
vi.mock("@/utils/showGraphLayout", async (orig) => ({
  ...(await orig<typeof import("@/utils/showGraphLayout")>()),
  getShowGraphPlacement: () => null,
  computeShowGraphPlacement: () => new Promise((done) => (answer = () => done({ note: null } as never))),
}));
vi.mock("@/utils/layout", async (orig) => ({
  ...(await orig<typeof import("@/utils/layout")>()),
  // show_graph's places: everything moves.
  applyLayout: (_style: string, nodes: Node[]) => nodes.map((n) => ({ ...n, position: { x: 999, y: 999 } })),
}));

import { applyShowGraphLayoutNow } from "./useShowGraphLayout";
import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";

const node = (id: string, x: number, y: number): Node => ({ id, type: "mechanismNode", position: { x, y }, data: { label: id } });

beforeEach(() => {
  answer = null;
  useGraphSettings.setState({ layoutStyle: "showgraph", showLearning: true });
  useModelStore.setState({
    filePath: "/models/MontagueDayanSejnowski96.py",
    compositionNames: ["comp"],
    activeComposition: "comp",
    autoLayout: true,
    nodes: [node("SAMPLE", 58, 900), node("Action Selection", 38, 720)],
    edges: [],
  });
});

describe("a late show_graph answer (#501, #913)", () => {
  it("in Automatic, arranges the graph as show_graph does", async () => {
    const asked = applyShowGraphLayoutNow();
    await vi.waitFor(() => expect(answer).not.toBeNull());
    answer!();
    await asked;
    expect(useModelStore.getState().nodes.map((n) => n.position)).toEqual([{ x: 999, y: 999 }, { x: 999, y: 999 }]);
  });

  it("after a switch to Custom, leaves the custom layout as it is", async () => {
    const asked = applyShowGraphLayoutNow();
    await vi.waitFor(() => expect(answer).not.toBeNull());
    useModelStore.setState({ autoLayout: false }); // the switch to Custom, before the answer
    answer!();
    await asked;
    expect(useModelStore.getState().nodes.map((n) => n.position)).toEqual([{ x: 58, y: 900 }, { x: 38, y: 720 }]);
  });
});
