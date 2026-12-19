import { beforeEach, describe, expect, it, vi } from "vitest";

// #609: the badge and pill size, and the Play speed, are remembered per
// browser. The suite runs on node, not jsdom: stub localStorage, as
// fitButtonStyleStore.test.ts does.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

async function marks() {
  vi.resetModules();
  return import("./canvasMarkSizeStore");
}
async function speed() {
  vi.resetModules();
  return import("./playSpeedStore");
}

describe("badge and value pill size (#609 B1)", () => {
  beforeEach(() => localStorage.clear());

  it("is 11 px by default, and remembered", async () => {
    let m = await marks();
    expect(m.useCanvasMarkSizeStore.getState().size).toBe(11);
    m.useCanvasMarkSizeStore.getState().setSize(14);
    expect(localStorage.getItem(m.CANVAS_MARK_SIZE_KEY)).toBe("14");
    m = await marks();
    expect(m.useCanvasMarkSizeStore.getState().size).toBe(14);
  });

  it("ignores a size it doesn't offer", async () => {
    localStorage.setItem("psyneuview.graph.markSize", "40");
    const m = await marks();
    expect(m.useCanvasMarkSizeStore.getState().size).toBe(11);
    m.useCanvasMarkSizeStore.getState().setSize(3);
    expect(m.useCanvasMarkSizeStore.getState().size).toBe(11);
  });

  it("counter-scales by the zoom, so the mark keeps its size on screen", async () => {
    const m = await marks();
    // The canvas's zoom and the size, as CSS variables for the nodes.
    expect(m.canvasMarkVars(0.52, 11)).toEqual({ "--pnv-canvas-zoom": "0.52", "--pnv-canvas-mark-size": "11px" });
    expect(m.canvasMarkVars(0, 11)["--pnv-canvas-zoom"]).toBe("1");
    expect(m.canvasMarkVars(Number.NaN, 11)["--pnv-canvas-zoom"]).toBe("1");
    // The badge scales by 1 / zoom: drawn inside a graph zoomed by z, it
    // measures size × (1 / z) × z = size on screen, at every zoom.
    expect(m.COUNTER_ZOOM).toBe("scale(calc(1 / var(--pnv-canvas-zoom, 1)))");
    expect(m.MARK_FONT_SIZE).toBe("var(--pnv-canvas-mark-size, 11px)");
    for (const z of [0.52, 0.69, 0.91, 1.1, 2]) {
      expect(11 * (1 / Number(m.canvasMarkVars(z, 11)["--pnv-canvas-zoom"])) * z).toBeCloseTo(11);
    }
  });
});

describe("Play speed (#609 decision 9)", () => {
  beforeEach(() => localStorage.clear());

  it("is 1× by default, reads '1× speed', and is remembered", async () => {
    let m = await speed();
    expect(m.usePlaySpeedStore.getState().speed).toBe(1);
    expect(m.playSpeedLabel(1)).toBe("1× speed");
    m.usePlaySpeedStore.getState().setSpeed(0.25);
    m = await speed();
    expect(m.usePlaySpeedStore.getState().speed).toBe(0.25);
  });

  it("ignores a speed it doesn't offer", async () => {
    localStorage.setItem("psyneuview.trace.playSpeed", "7");
    const m = await speed();
    expect(m.usePlaySpeedStore.getState().speed).toBe(1);
  });
});
