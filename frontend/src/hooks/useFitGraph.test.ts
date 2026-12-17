import { describe, expect, it, vi } from "vitest";
import { boundsWithPoints, drawnBounds, fitViewport, unionRect, whenMeasured } from "./useFitGraph";

describe("boundsWithPoints (#52)", () => {
  const rect = { x: 0, y: 0, width: 100, height: 50 };

  it("keeps the nodes' box when there are no curves", () => {
    expect(boundsWithPoints(rect, [])).toEqual(rect);
  });

  it("grows to take in a curve that swings outside the nodes", () => {
    expect(boundsWithPoints(rect, [{ x: -40, y: 10 }, { x: 50, y: 80 }])).toEqual({
      x: -40,
      y: 0,
      width: 140,
      height: 80,
    });
  });
});

describe("fitViewport (#54)", () => {
  /** Where `b` lands on screen under viewport `v`. */
  const onScreen = (b: { x: number; y: number; width: number; height: number }, v: { x: number; y: number; zoom: number }) => ({
    left: b.x * v.zoom + v.x,
    top: b.y * v.zoom + v.y,
    right: (b.x + b.width) * v.zoom + v.x,
    bottom: (b.y + b.height) * v.zoom + v.y,
  });

  it("a wide graph fills the width, less the margin, and is centred", () => {
    const b = { x: 100, y: -50, width: 2000, height: 500 };
    const v = fitViewport(b, 1300, 944, { margin: 24 });
    const s = onScreen(b, v);
    expect(s.left).toBeCloseTo(24);
    expect(1300 - s.right).toBeCloseTo(24);
    // The vertical margins are just what's left, split evenly.
    expect(s.top).toBeCloseTo(944 - s.bottom);
    expect(s.top).toBeGreaterThan(24);
  });

  it("a tall graph fills the height, less the margin, and is centred", () => {
    const b = { x: 0, y: 0, width: 300, height: 1200 };
    const v = fitViewport(b, 1300, 944, { margin: 24 });
    const s = onScreen(b, v);
    expect(s.top).toBeCloseTo(24);
    expect(944 - s.bottom).toBeCloseTo(24);
    expect(s.left).toBeCloseTo(1300 - s.right);
  });

  it("keeps the zoom within the canvas's limits", () => {
    const tiny = { x: 0, y: 0, width: 10, height: 10 };
    expect(fitViewport(tiny, 1000, 800, { maxZoom: 2 }).zoom).toBe(2);
    const huge = { x: 0, y: 0, width: 1e6, height: 1e6 };
    expect(fitViewport(huge, 1000, 800, { minZoom: 0.02 }).zoom).toBe(0.02);
  });

  it("shrinks the margin on a very small canvas", () => {
    const b = { x: 0, y: 0, width: 100, height: 10 };
    const v = fitViewport(b, 100, 100, { margin: 24 });
    const s = onScreen(b, v);
    expect(s.left).toBeCloseTo(10);
    expect(100 - s.right).toBeCloseTo(10);
  });

  it("copes with a graph with no width or height", () => {
    const v = fitViewport({ x: 5, y: 5, width: 0, height: 0 }, 800, 600);
    expect(v).toEqual({ x: 395, y: 295, zoom: 1 });
  });
});

describe("drawnBounds and unionRect (#507)", () => {
  const drawn = (rects: { left: number; top: number; width: number; height: number }[]) => ({
    querySelectorAll: () =>
      rects.map((r) => ({
        getBoundingClientRect: () => ({ ...r, right: r.left + r.width, bottom: r.top + r.height }),
      })),
  }) as unknown as ParentNode;

  it("reads what was drawn on screen back in graph units", () => {
    // Canvas at (100, 50) on screen, panned by (20, 10), at zoom 2.
    const dom = drawn([
      { left: 140, top: 80, width: 40, height: 20 }, // a path: graph (10, 10) to (30, 20)
      { left: 300, top: 60, width: 0, height: 0 }, // nothing drawn: ignored
    ]);
    expect(drawnBounds(dom, [20, 10, 2], { left: 100, top: 50 })).toEqual({ x: 10, y: 10, width: 20, height: 10 });
  });

  it("is null when nothing is drawn", () => {
    expect(drawnBounds(drawn([]), [0, 0, 1], { left: 0, top: 0 })).toBeNull();
    expect(drawnBounds(null, [0, 0, 1], { left: 0, top: 0 })).toBeNull();
  });

  it("grows the node bounds to take in a self-loop bulging past them", () => {
    const nodes = { x: 0, y: 0, width: 100, height: 50 };
    expect(unionRect(nodes, { x: 80, y: -30, width: 60, height: 40 })).toEqual({ x: 0, y: -30, width: 140, height: 80 });
    expect(unionRect(nodes, null)).toBe(nodes);
  });
});

describe("Fit and nodes not measured yet (#818)", () => {
  /** Frames run by hand. */
  function frames() {
    let next: (() => void) | null = null;
    return { ask: (f: () => void) => ((next = f), 1), cancel: () => void (next = null), run: () => { const f = next; next = null; f?.(); }, waiting: () => next !== null };
  }

  it("fits at once when they are measured", () => {
    const f = frames();
    const fit = vi.fn();
    whenMeasured(() => true, fit, undefined, f.ask, f.cancel);
    expect(fit).toHaveBeenCalledTimes(1);
    expect(f.waiting()).toBe(false);
  });

  it("waits for them, and then fits once", () => {
    const f = frames();
    const fit = vi.fn();
    let measured = false;
    whenMeasured(() => measured, fit, undefined, f.ask, f.cancel);
    f.run();
    f.run();
    expect(fit).not.toHaveBeenCalled();
    measured = true;
    f.run();
    f.run();
    expect(fit).toHaveBeenCalledTimes(1);
  });

  it("doesn't fit when stopped, or when the user has moved the view meanwhile", () => {
    const f = frames();
    const fit = vi.fn();
    whenMeasured(() => false, fit, undefined, f.ask, f.cancel)();
    expect(f.waiting()).toBe(false);
    let wanted = true;
    whenMeasured(() => false, fit, () => wanted, f.ask, f.cancel);
    wanted = false;
    f.run();
    expect(f.waiting()).toBe(false);
    expect(fit).not.toHaveBeenCalled();
  });

  it("doesn't wait for ever for a node that is never measured", () => {
    const f = frames();
    const fit = vi.fn();
    whenMeasured(() => false, fit, undefined, f.ask, f.cancel);
    for (let i = 0; i < 1000 && f.waiting(); i++) f.run();
    expect(fit).toHaveBeenCalledTimes(1);
  });
});
