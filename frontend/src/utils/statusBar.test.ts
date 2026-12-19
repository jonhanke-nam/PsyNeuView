import { describe, expect, it } from "vitest";
import {
  countsFor,
  fileCountsText,
  loadedInText,
  mentionsIdentifier,
  plural,
  viewedCountsText,
  warningBadgeLabel,
  warningBadgeText,
  warningBadgeTip,
  warningLine,
} from "./statusBar";

describe("the status bar's words (#605)", () => {
  it("uses the singular for one (B15)", () => {
    expect(plural(1, "mechanism")).toBe("1 mechanism");
    expect(plural(0, "mechanism")).toBe("0 mechanisms");
    expect(plural(2, "projection")).toBe("2 projections");
    expect(viewedCountsText({ mechanismCount: 1, projectionCount: 1 })).toBe("1 mechanism · 1 projection");
    expect(viewedCountsText({ mechanismCount: 4, projectionCount: 3, nestedCompositionCount: 1 })).toBe(
      "4 mechanisms · 3 projections · 1 nested composition",
    );
    expect(fileCountsText({ mechanismCount: 4, projectionCount: 3, compositionCount: 1 })).toBe(
      "4 mechanisms · 3 projections · 1 composition",
    );
  });

  it("counts the viewed composition, by variable or nested name", () => {
    const d = {
      mechanismCount: 4, projectionCount: 3,
      compositionCounts: { outer: { mechanismCount: 4, projectionCount: 3, nestedCompositionCount: 1 },
        inner: { mechanismCount: 2, projectionCount: 1, nestedCompositionCount: 0 } },
    };
    expect(countsFor(d, "inner")?.mechanismCount).toBe(2);
    expect(countsFor(d, "inner-1")?.mechanismCount).toBe(2);
    expect(countsFor(d, "missing")).toBeNull();
    expect(countsFor({ mechanismCount: 1, projectionCount: 0 }, "outer")).toBeNull();
  });

  it("writes the warning badge in both styles", () => {
    expect(warningBadgeText(1, "symbol")).toBe("⚠ 1");
    expect(warningBadgeText(3, "symbol")).toBe("⚠ 3");
    expect(warningBadgeText(1, "symbol-words")).toBe("⚠ 1 warning");
    expect(warningBadgeText(3, "symbol-words")).toBe("⚠ 3 warnings");
    expect(warningBadgeLabel(1)).toBe("1 warning");
    expect(warningBadgeTip(1)).toBe("1 warning: click to see it");
    expect(warningBadgeTip(2)).toBe("2 warnings: click to see them");
  });

  it("goes to the line of a variable named as a whole identifier only (B6)", () => {
    const lineMap = { a: 3, transfer: 9, inner_a: 12 };
    expect(mentionsIdentifier("node a is unused", "a")).toBe(true);
    expect(mentionsIdentifier("transfer is unused", "a")).toBe(false);
    expect(mentionsIdentifier("inner_a is unused", "a")).toBe(false);
    expect(warningLine("transfer is unused", ["a", "transfer"], lineMap)).toBe(9);
    expect(warningLine("inner_a is unused", ["a", "inner_a"], lineMap)).toBe(12);
    expect(warningLine("'a' has no projection", ["a"], lineMap)).toBe(3);
    expect(warningLine("Model was written for PsyNeuLink 0.18", ["a"], lineMap)).toBeNull();
  });

  it("says the load time in seconds", () => {
    expect(loadedInText(812)).toBe("Loaded in 0.8 s");
    expect(loadedInText(12_400)).toBe("Loaded in 12 s");
  });
});
