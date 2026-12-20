import { describe, expect, it } from "vitest";
import { CORNER_CLEARANCE_PX, STEP_ASIDE_PX, codeHandleCenter } from "./codeHandlePlace";

// #933: the code editor's ‹ sits in the middle of the graph's part of its
// divider (default), or of the whole divider, stepping aside near the
// bottom panel's edge ("Middle of the window").

const along = 40;

describe("codeHandleCenter, with the graph (#933)", () => {
  it("is the middle of the graph's segment, and follows the bottom panel's edge", () => {
    expect(codeHandleCenter({ place: "graph", total: 800, edge: 600, along })).toBe(300);
    expect(codeHandleCenter({ place: "graph", total: 800, edge: 300, along })).toBe(150);
  });

  it("is the middle of the whole divider when the bottom panel isn't below", () => {
    expect(codeHandleCenter({ place: "graph", total: 800, edge: null, along })).toBe(400);
  });

  it("keeps 24 px clear of the corner on a short graph, and sits in the middle when even that won't fit", () => {
    // 80 px: the middle (40) would leave 20 px; moved up to leave 24.
    const c = codeHandleCenter({ place: "graph", total: 800, edge: 80, along });
    expect(80 - (c + along / 2)).toBe(CORNER_CLEARANCE_PX);
    // 50 px: no room for 24 px of clearance; the middle.
    expect(codeHandleCenter({ place: "graph", total: 800, edge: 50, along })).toBe(25);
  });
});

describe("codeHandleCenter, middle of the window (#933)", () => {
  it("stays in the middle while the edge is far away", () => {
    expect(codeHandleCenter({ place: "window", total: 800, edge: 700, along })).toBe(400);
    expect(codeHandleCenter({ place: "window", total: 800, edge: null, along })).toBe(400);
  });

  it("steps aside to the middle of the longer piece when the edge comes within 40 px", () => {
    const near = 400 + along / 2 + STEP_ASIDE_PX - 1;
    expect(codeHandleCenter({ place: "window", total: 800, edge: near, along })).toBe(near / 2);
    expect(codeHandleCenter({ place: "window", total: 800, edge: 390, along })).toBe(390 + 410 / 2);
    // Just outside the threshold: back in the middle.
    expect(codeHandleCenter({ place: "window", total: 800, edge: 400 + along / 2 + STEP_ASIDE_PX, along })).toBe(400);
  });
});
