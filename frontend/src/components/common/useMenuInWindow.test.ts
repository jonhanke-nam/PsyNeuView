import { describe, expect, it } from "vitest";
import { placeDropdown, placeInWindow } from "./useMenuInWindow";

// A 160×120 menu in a 1000×700 window (#109).
describe("placeInWindow", () => {
  it("opens at the pointer when it fits", () => {
    expect(placeInWindow(100, 100, 160, 120, 1000, 700)).toEqual({ left: 100, top: 100 });
  });
  it("opens upward from the pointer near the bottom edge", () => {
    expect(placeInWindow(100, 650, 160, 120, 1000, 700)).toEqual({ left: 100, top: 530 });
  });
  it("opens to the left of the pointer near the right edge", () => {
    expect(placeInWindow(950, 100, 160, 120, 1000, 700)).toEqual({ left: 790, top: 100 });
  });
  it("stays inside a window too short for it to open upward", () => {
    expect(placeInWindow(100, 60, 160, 120, 1000, 100).top).toBe(4);
  });
  it("never leaves the bottom edge even when the space above is short", () => {
    const { top } = placeInWindow(100, 90, 160, 120, 1000, 200);
    expect(top + 120).toBeLessThanOrEqual(196);
    expect(top).toBeGreaterThanOrEqual(4);
  });
});

// A 240×150 drop-down under a button in a 1000×700 window (#606 B9).
describe("placeDropdown", () => {
  const button = { left: 100, top: 40, bottom: 60 };
  it("opens under the button, left edges aligned, when it fits", () => {
    expect(placeDropdown(button, 240, 150, 1000, 700)).toEqual({ left: 100, top: 62 });
  });
  it("moves left only as far as it must near the right edge", () => {
    expect(placeDropdown({ ...button, left: 900 }, 240, 150, 1000, 700).left).toBe(756);
  });
  it("never leaves the left edge", () => {
    expect(placeDropdown({ ...button, left: -30 }, 240, 150, 1000, 700).left).toBe(4);
  });
  it("opens above the button when there is no room below", () => {
    expect(placeDropdown({ left: 100, top: 600, bottom: 620 }, 240, 150, 1000, 700).top).toBe(448);
  });
  it("stays inside a window too short for either", () => {
    const { top } = placeDropdown({ left: 100, top: 60, bottom: 80 }, 240, 150, 1000, 170);
    expect(top).toBe(16);
  });
});
