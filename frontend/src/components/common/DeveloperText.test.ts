import { describe, expect, it } from "vitest";
import { developerColor, developerTextParts, hasDeveloperLead } from "./DeveloperText";
import { SHOW_GRAPH_TAB_NOTE } from "@/utils/showGraphTabSetting";
import { developerTip } from "./DeveloperBadge";

// #932: a developer tooltip's lead is bold and light purple; #934: in the
// sentence that explains the purple, "Purple" and "developer things" are purple.

describe("developer text (#932, #934)", () => {
  it("cuts the show_graph note into its lead, the purple words and the rest", () => {
    expect(developerTextParts(SHOW_GRAPH_TAB_NOTE)).toEqual([
      { text: "Developer tab:", kind: "lead" },
      { text: " PsyNeuLink's own drawing of the model, for checking PsyNeuView's graph against it. ", kind: "plain" },
      { text: "Purple", kind: "purple" },
      { text: " marks ", kind: "plain" },
      { text: "developer things", kind: "purple" },
      { text: ". Turn it off in Settings ▸ Developer.", kind: "plain" },
    ]);
  });

  it("knows a developer tooltip by its lead, and only by it", () => {
    expect(hasDeveloperLead(SHOW_GRAPH_TAB_NOTE)).toBe(true);
    expect(hasDeveloperLead(developerTip("Browse PsyNeuLink pytest tests"))).toBe(true);
    expect(hasDeveloperLead("Developer setting: regular users don't need it")).toBe(true);
    expect(hasDeveloperLead("Open the Developer section")).toBe(false);
    expect(hasDeveloperLead("Undo: Moved node A")).toBe(false);
  });

  it("the upgrade notice's purple words, with no lead", () => {
    const parts = developerTextParts("It is kept on for you, with its name in purple, the color of developer things.");
    expect(parts.filter((p) => p.kind !== "plain")).toEqual([
      { text: "purple", kind: "purple" },
      { text: "developer things", kind: "purple" },
    ]);
  });

  it("the purple for each background", () => {
    expect(developerColor("light")).toBe("var(--pnv-developer)");
    expect(developerColor("tooltip")).toBe("var(--pnv-tooltip-developer)");
  });
});
