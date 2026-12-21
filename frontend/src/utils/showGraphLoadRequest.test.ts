import { describe, expect, it } from "vitest";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import { showGraphLoadRequest, showGraphLoadRequestFor } from "./showGraphLoadRequest";

describe("showGraphLoadRequestFor (#27)", () => {
  it("asks nothing extra unless the layout is Like show_graph", () => {
    expect(showGraphLoadRequestFor("layered", true, false, "comp")).toEqual({});
    expect(showGraphLoadRequestFor("force", true, false, null)).toEqual({});
  });

  it("carries the options the layout will ask with, and the open composition", () => {
    expect(showGraphLoadRequestFor("showgraph", true, false, "EGO_comp")).toEqual({
      show_graph: { show_controller: true, show_learning: false, composition: "EGO_comp" },
    });
  });

  it("leaves the composition out before one is open", () => {
    expect(showGraphLoadRequestFor("showgraph", false, true, null)).toEqual({
      show_graph: { show_controller: false, show_learning: true },
    });
  });
});

describe("showGraphLoadRequest for the file being loaded (#965)", () => {
  it("sends the open composition only when reloading its own model", () => {
    useGraphSettings.setState({ layoutStyle: "showgraph", showController: true, showLearning: false });
    useModelStore.setState({ filePath: "/m/simple_stroop.py", activeComposition: "stroop_model" });
    // Opening EGO with Stroop on screen: Stroop's composition is not EGO's.
    expect(showGraphLoadRequest("/m/Giallanza2024_ego_study2.py")).toEqual({
      show_graph: { show_controller: true, show_learning: false },
    });
    // Reloading Stroop (a view switch) keeps it.
    expect(showGraphLoadRequest("/m/simple_stroop.py").show_graph?.composition).toBe("stroop_model");
    expect(showGraphLoadRequest().show_graph?.composition).toBe("stroop_model");
  });
});
