import { beforeEach, describe, expect, it } from "vitest";
import { useGraphSettings } from "./graphSettingsStore";

// #41: Smooth edges are the default, alongside the Standard ("Like
// show_graph") default layout (#31), which draws curves. #607 B6: picking a
// style no longer overrides the line style someone chose in Lines ▾.
describe("edge style and the automatic style", () => {
  const initial = useGraphSettings.getState();
  beforeEach(() => useGraphSettings.setState(initial, true));

  it("starts with Smooth edges, still routed around nodes", () => {
    expect(initial.edgeRouting).toBe("spline");
    expect(initial.avoidNodes).toBe(true);
  });

  it("every style keeps the line style chosen, Standard included (#607 B6)", () => {
    useGraphSettings.getState().setEdgeRouting("smoothstep");
    for (const style of ["showgraph", "layered", "radial", "force"] as const) {
      useGraphSettings.getState().setLayoutStyle(style);
      expect(useGraphSettings.getState().layoutStyle).toBe(style);
      expect(useGraphSettings.getState().edgeRouting).toBe("smoothstep");
    }
  });
});
