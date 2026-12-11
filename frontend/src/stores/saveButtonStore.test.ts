import { describe, expect, it } from "vitest";
import { isSaveButtonMode, saveButtonState } from "./saveButtonStore";

describe("Show Save button (#722)", () => {
  it("Automatic hides it while autosave is on, keeping its place", () => {
    expect(saveButtonState("auto", true)).toBe("hidden");
    expect(saveButtonState("auto", false)).toBe("shown");
  });
  it("Always and Never ignore autosave", () => {
    expect(saveButtonState("always", true)).toBe("shown");
    expect(saveButtonState("never", false)).toBe("gone");
  });
  it("accepts only the three values", () => {
    expect(isSaveButtonMode("auto")).toBe(true);
    expect(isSaveButtonMode("sometimes")).toBe(false);
  });
});
