import { describe, it, expect } from "vitest";
import { centredPan, fitPlacement, keepCentre, zoomAbout, FIT_MARGIN, FIT_FLOOR, MAX_ZOOM } from "./showGraphFit";

/** The picture's on-screen box for a placement. */
function box(content: { w: number; h: number }, p: { zoom: number; pan: { x: number; y: number } }) {
  return { left: p.pan.x, top: p.pan.y, right: p.pan.x + content.w * p.zoom, bottom: p.pan.y + content.h * p.zoom };
}

describe("show_graph tab fit (#526)", () => {
  it("scales a small picture up to fill the panel's width, centred", () => {
    const content = { w: 150, h: 140 };
    const panel = { w: 1900, h: 560 };
    const p = fitPlacement(content, panel)!;
    // Height is the tighter side here: fills it with the margin.
    expect(p.zoom).toBeCloseTo((560 - 2 * FIT_MARGIN) / 140);
    const b = box(content, p);
    expect(b.top).toBeCloseTo(FIT_MARGIN);
    expect(panel.h - b.bottom).toBeCloseTo(FIT_MARGIN);
    expect(b.left).toBeCloseTo(panel.w - b.right);
  });

  it("scales a large picture down, keeping its proportions", () => {
    const content = { w: 4000, h: 1000 };
    const panel = { w: 1000, h: 600 };
    const p = fitPlacement(content, panel)!;
    expect(p.zoom).toBeCloseTo((1000 - 2 * FIT_MARGIN) / 4000);
    const b = box(content, p);
    expect(b.left).toBeCloseTo(FIT_MARGIN);
    expect(b.top).toBeCloseTo(panel.h - b.bottom);
    expect((b.right - b.left) / (b.bottom - b.top)).toBeCloseTo(4);
  });

  it("is never the old fixed 50%", () => {
    expect(fitPlacement({ w: 300, h: 200 }, { w: 1200, h: 500 })!.zoom).not.toBe(0.5);
  });

  it("has nothing to fit to while the tab is hidden or the picture not laid out", () => {
    expect(fitPlacement({ w: 300, h: 200 }, { w: 0, h: 0 })).toBeNull();
    expect(fitPlacement({ w: 0, h: 0 }, { w: 800, h: 400 })).toBeNull();
  });

  it("stays within its limits for a tiny or a huge picture", () => {
    expect(fitPlacement({ w: 2, h: 2 }, { w: 2000, h: 2000 })!.zoom).toBe(MAX_ZOOM);
    expect(fitPlacement({ w: 1e7, h: 1e7 }, { w: 200, h: 200 })!.zoom).toBe(FIT_FLOOR);
  });

  it("centres a picture at actual size, smaller or larger than the panel", () => {
    expect(centredPan({ w: 200, h: 100 }, { w: 1000, h: 500 }, 1)).toEqual({ x: 400, y: 200 });
    expect(centredPan({ w: 2000, h: 100 }, { w: 1000, h: 500 }, 1)).toEqual({ x: -500, y: 200 });
  });

  it("zooming about a point keeps that point still", () => {
    const start = { zoom: 1, pan: { x: 100, y: 50 } };
    const anchor = { x: 300, y: 200 };
    const p = zoomAbout(start, 2, anchor);
    // The picture point under the anchor before and after.
    const before = { x: (anchor.x - start.pan.x) / start.zoom, y: (anchor.y - start.pan.y) / start.zoom };
    const after = { x: (anchor.x - p.pan.x) / p.zoom, y: (anchor.y - p.pan.y) / p.zoom };
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("a resize keeps a centred picture centred", () => {
    const content = { w: 200, h: 100 };
    const before = { w: 1000, h: 500 };
    const after = { w: 800, h: 300 };
    const p = keepCentre({ zoom: 1, pan: centredPan(content, before, 1) }, before, after);
    expect(p.pan).toEqual(centredPan(content, after, 1));
  });
});
