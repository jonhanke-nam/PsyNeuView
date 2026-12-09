import { describe, expect, it } from "vitest";
import { SETTLE_MS, settleWaitMs } from "./settle";

describe("settleWaitMs (#636)", () => {
  it("shows a change at once when nobody has typed", () => {
    expect(settleWaitMs(10_000, 0)).toBe(0);
  });
  it("shows a change at once when the last key was long enough ago", () => {
    expect(settleWaitMs(10_000, 10_000 - SETTLE_MS)).toBe(0);
    expect(settleWaitMs(10_000, 1_000)).toBe(0);
  });
  it("waits out the rest of the settle time after a recent key", () => {
    expect(settleWaitMs(10_000, 9_900)).toBe(SETTLE_MS - 100);
    expect(settleWaitMs(10_000, 10_000)).toBe(SETTLE_MS);
  });
  it("takes its settle time as an argument", () => {
    expect(settleWaitMs(1_000, 900, 300)).toBe(200);
  });
});
