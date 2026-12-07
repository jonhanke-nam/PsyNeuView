import { describe, expect, it } from "vitest";
import { fitAvoidingOverlays, fitInBox, freeBoxes, nodesUnderOverlays, overlaps, toScreen, type Box } from "./canvasFreeSpace";

const W = 1200;
const H = 600;
// React Flow's zoom controls: bottom-left, 26 px wide, about 110 px tall.
const CONTROLS: Box = { x0: 15, y0: H - 125, x1: 41, y1: H - 15 };
// A Legend in the top-right corner.
const LEGEND: Box = { x0: W - 212, y0: 12, x1: W - 12, y1: 160 };

const inside = (inner: Box, outer: Box) =>
  inner.x0 >= outer.x0 - 1e-6 && inner.y0 >= outer.y0 - 1e-6 && inner.x1 <= outer.x1 + 1e-6 && inner.y1 <= outer.y1 + 1e-6;

describe("overlaps / nodesUnderOverlays (#533)", () => {
  it("counts a node that is partly under an overlay, and not one that only touches it", () => {
    const nodes = [
      { id: "a", x0: 30, y0: H - 60, x1: 120, y1: H - 30 }, // under the controls
      { id: "b", x0: 41, y0: H - 60, x1: 120, y1: H - 30 }, // edge to edge
      { id: "c", x0: 500, y0: 300, x1: 600, y1: 340 },
    ];
    expect(nodesUnderOverlays(nodes, [CONTROLS, LEGEND])).toEqual(["a"]);
    expect(overlaps(nodes[1], CONTROLS)).toBe(false);
  });
});

describe("fitInBox (#533)", () => {
  it("fits and centres inside an offset box, less the margin", () => {
    const b = { x: 0, y: 0, width: 400, height: 100 };
    const free: Box = { x0: 100, y0: 50, x1: 900, y1: 550 };
    const v = fitInBox(b, free, { margin: 24 });
    const s = toScreen(b, v);
    expect(s.x0).toBeCloseTo(124);
    expect(s.x1).toBeCloseTo(876);
    expect((s.y0 + s.y1) / 2).toBeCloseTo(300);
  });
});

describe("freeBoxes (#533)", () => {
  it("is the whole canvas with no overlays", () => {
    expect(freeBoxes(W, H, [])).toEqual([{ x0: 0, y0: 0, x1: W, y1: H }]);
  });

  it("keeps every box clear of every overlay", () => {
    const boxes = freeBoxes(W, H, [CONTROLS, LEGEND]);
    expect(boxes.length).toBeGreaterThan(0);
    for (const b of boxes) {
      expect(overlaps(b, CONTROLS, 0)).toBe(false);
      expect(overlaps(b, LEGEND, 0)).toBe(false);
    }
  });

  it("ignores an overlay outside the canvas", () => {
    expect(freeBoxes(W, H, [{ x0: W + 10, y0: 0, x1: W + 50, y1: 40 }])).toEqual([{ x0: 0, y0: 0, x1: W, y1: H }]);
  });
});

describe("fitAvoidingOverlays (#533)", () => {
  it("is the plain fit when no node lands under an overlay", () => {
    // A tall narrow graph: the plain fit leaves the corners empty.
    const bounds = { x: 0, y: 0, width: 200, height: 600 };
    const nodes = [{ x: 50, y: 0, width: 100, height: 40 }, { x: 50, y: 560, width: 100, height: 40 }];
    const v = fitAvoidingOverlays(bounds, nodes, W, H, [CONTROLS, LEGEND], { margin: 24 });
    expect(v).toEqual(fitInBox(bounds, { x0: 0, y0: 0, x1: W, y1: H }, { margin: 24 }));
  });

  it("keeps every node clear of the overlays when the plain fit would cover one", () => {
    // A wide graph with nodes in its corners: the plain fit puts the
    // bottom-left node under the zoom controls and the top-right one under the Legend.
    const bounds = { x: 0, y: 0, width: 1000, height: 400 };
    const nodes = [
      { x: 0, y: 360, width: 120, height: 40 },
      { x: 880, y: 0, width: 120, height: 40 },
      { x: 440, y: 180, width: 120, height: 40 },
    ];
    const plain = fitInBox(bounds, { x0: 0, y0: 0, x1: W, y1: H }, { margin: 24 });
    expect(nodesUnderOverlays(nodes.map((n, i) => ({ id: String(i), ...toScreen(n, plain) })), [CONTROLS, LEGEND]).length).toBeGreaterThan(0);

    const v = fitAvoidingOverlays(bounds, nodes, W, H, [CONTROLS, LEGEND], { margin: 24 });
    const onScreen = nodes.map((n, i) => ({ id: String(i), ...toScreen(n, v) }));
    expect(nodesUnderOverlays(onScreen, [CONTROLS, LEGEND])).toEqual([]);
    // The whole graph is still on the canvas, and not shrunk more than it has to be.
    expect(inside(toScreen(bounds, v), { x0: 0, y0: 0, x1: W, y1: H })).toBe(true);
    expect(v.zoom).toBeLessThan(plain.zoom);
    expect(v.zoom).toBeGreaterThan(plain.zoom * 0.7);
  });

  it("trims the side that costs least", () => {
    // A wide graph limited by width: losing height to the controls costs
    // nothing, so the zoom is the same as the plain fit's.
    const bounds = { x: 0, y: 0, width: 1000, height: 100 };
    const nodes = [{ x: 0, y: 0, width: 1000, height: 100 }];
    const tallControls: Box = { x0: 15, y0: 200, x1: 41, y1: H - 15 };
    const v = fitAvoidingOverlays(bounds, nodes, W, H, [tallControls], { margin: 24 });
    const plain = fitInBox(bounds, { x0: 0, y0: 0, x1: W, y1: H }, { margin: 24 });
    expect(v.zoom).toBeCloseTo(plain.zoom);
    expect(nodesUnderOverlays([{ id: "n", ...toScreen(nodes[0], v) }], [tallControls])).toEqual([]);
  });

  it("falls back to the plain fit when the overlays leave no room", () => {
    const bounds = { x: 0, y: 0, width: 100, height: 100 };
    const nodes = [bounds];
    const all: Box = { x0: 0, y0: 0, x1: W, y1: H };
    expect(fitAvoidingOverlays(bounds, nodes, W, H, [all])).toEqual(fitInBox(bounds, all));
  });
});
