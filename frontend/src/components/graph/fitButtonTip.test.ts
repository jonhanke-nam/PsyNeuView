import { describe, expect, it } from "vitest";
import { fitButtonTip } from "./OffscreenNodesIndicator";

// #609 decision 8: the off-screen notice is a dot on Fit, whose tooltip says
// how many nodes are off screen.
describe("the Fit button's tooltip", () => {
  it("says what Fit does, with its keys", () => {
    expect(fitButtonTip(0, "⌘9 or ⇧1")).toBe("Fit the graph to the window (⌘9 or ⇧1)");
    expect(fitButtonTip(0, "")).toBe("Fit the graph to the window");
  });

  it("says how many nodes are off screen when some are", () => {
    expect(fitButtonTip(3, "⌘9 or ⇧1")).toBe("3 nodes are off screen. Fit to see them all (⌘9 or ⇧1)");
    expect(fitButtonTip(1, "")).toBe("1 node is off screen. Fit to see them all");
  });
});
