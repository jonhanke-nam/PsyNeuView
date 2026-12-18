import { describe, expect, it } from "vitest";
import { describedWithTip, describedWithoutTip } from "./AppTooltip";

describe("the tooltip's part of aria-describedby (#868)", () => {
  it("adds its id once, after what the control had", () => {
    expect(describedWithTip(null, "tip")).toBe("tip");
    expect(describedWithTip("err", "tip")).toBe("err tip");
    expect(describedWithTip("err tip", "tip")).toBe("err tip");
  });
  it("takes away only its own id, keeping one added while it showed", () => {
    expect(describedWithoutTip("tip", "tip")).toBeNull();
    expect(describedWithoutTip("tip err", "tip")).toBe("err");
    expect(describedWithoutTip("err", "tip")).toBe("err");
    expect(describedWithoutTip(null, "tip")).toBeNull();
  });
});
