import { describe, expect, it } from "vitest";
import { settleStep } from "./useRefitOnSpaceChange";

describe("the wait before the view follows a change of space (#533)", () => {
  const settled = { w: 912, h: 527 };

  it("is nothing to wait for while the space is as it was", () => {
    expect(settleStep(settled, null, { w: 912, h: 527 })).toBe("same");
  });

  it("starts when the space changes", () => {
    expect(settleStep(settled, null, { w: 912, h: 477 })).toBe("restart");
  });

  it("isn't put off by other updates at the new size, such as a node being dragged", () => {
    // A drag updates the canvas's store on every move. Restarting the wait on
    // each one held the re-fit until the drop, then moved the view under the
    // node just dropped (edge-routing-no-crossings, #444).
    expect(settleStep(settled, { w: 912, h: 477 }, { w: 912, h: 477 })).toBe("wait");
  });

  it("starts again when the space changes again, as while a divider is dragged", () => {
    expect(settleStep(settled, { w: 912, h: 477 }, { w: 912, h: 460 })).toBe("restart");
  });
});
