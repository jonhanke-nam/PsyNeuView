import { describe, expect, it } from "vitest";
import { DEFAULT_REDUCE_MOTION, isReduceMotion, motionIsReduced, REDUCE_MOTION_CHOICES } from "./reduceMotion";

describe("reduce motion (#637)", () => {
  it("follows the system by default", () => {
    expect(DEFAULT_REDUCE_MOTION).toBe("system");
    expect(motionIsReduced("system", true)).toBe(true);
    expect(motionIsReduced("system", false)).toBe(false);
  });
  it("On and Off decide whatever the system says", () => {
    for (const asks of [true, false]) {
      expect(motionIsReduced("on", asks)).toBe(true);
      expect(motionIsReduced("off", asks)).toBe(false);
    }
  });
  it("knows its three choices and nothing else", () => {
    expect(REDUCE_MOTION_CHOICES.map((c) => c.id)).toEqual(["system", "on", "off"]);
    expect(isReduceMotion("on")).toBe(true);
    expect(isReduceMotion("reduce")).toBe(false);
    expect(isReduceMotion(null)).toBe(false);
  });
});
