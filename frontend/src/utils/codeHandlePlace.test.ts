import { describe, expect, it } from "vitest";
import { codeHandleCenter } from "./codeHandlePlace";

// #982: the code editor's ‹ sits level with the bar between the graph and
// the bottom panel (default), or in the middle of the window; with no bar on
// that side, in the middle either way.

const along = 40;

describe("codeHandleCenter, at the divider (#982)", () => {
  it("is level with the bar, and follows it", () => {
    expect(codeHandleCenter({ place: "divider", total: 800, edge: 600, along })).toBe(600);
    expect(codeHandleCenter({ place: "divider", total: 800, edge: 300, along })).toBe(300);
  });

  it("stays wholly on the divider when the bar is near an end", () => {
    expect(codeHandleCenter({ place: "divider", total: 800, edge: 5, along })).toBe(20);
    expect(codeHandleCenter({ place: "divider", total: 800, edge: 795, along })).toBe(780);
  });
});

describe("codeHandleCenter, middle of the window (#982)", () => {
  it("is the middle of the whole divider, wherever the bar is", () => {
    expect(codeHandleCenter({ place: "window", total: 800, edge: 700, along })).toBe(400);
    expect(codeHandleCenter({ place: "window", total: 800, edge: 410, along })).toBe(400);
  });
});

describe("codeHandleCenter, no bar on that side (#982)", () => {
  it("is in the middle, whichever is chosen", () => {
    for (const place of ["divider", "window"] as const) {
      expect(codeHandleCenter({ place, total: 800, edge: null, along })).toBe(400);
      // A bar at or past either end counts as none.
      expect(codeHandleCenter({ place, total: 800, edge: 0, along })).toBe(400);
      expect(codeHandleCenter({ place, total: 800, edge: 800, along })).toBe(400);
    }
  });
});
