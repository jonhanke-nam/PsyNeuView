import { beforeEach, describe, expect, it, vi } from "vitest";

// #594: the buttons on a composition are Medium by default, larger than the
// 28 x 26 px they were, at least the 24 x 24 px a target should be, and none
// grows past the room the frame's header has for it. The suite runs on node,
// not jsdom: stub localStorage, as fitButtonStyleStore.test.ts does.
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

async function load() {
  vi.resetModules();
  return import("./compositionButtonSizeStore");
}

describe("the composition button size setting (#594)", () => {
  beforeEach(() => localStorage.clear());

  it("is Medium by default, larger than before, with a larger symbol", async () => {
    const m = await load();
    expect(m.DEFAULT_COMPOSITION_BUTTON_SIZE).toBe("medium");
    expect(m.useCompositionButtonSizeStore.getState().size).toBe("medium");
    const medium = m.compositionButtonDims("medium");
    const before = { width: 28, height: 26, glyph: 15, minScreen: 18 };
    expect(medium.width).toBeGreaterThan(before.width);
    expect(medium.height).toBeGreaterThan(before.height);
    expect(medium.glyph).toBeGreaterThan(before.glyph);
    // Small keeps the old size, for anyone who liked it.
    expect(m.compositionButtonDims("small")).toEqual(before);
  });

  it("every size is a comfortable target, and each is larger than the last", async () => {
    const m = await load();
    const all = m.COMPOSITION_BUTTON_SIZES.map((s) => s.dims);
    for (const d of all) {
      expect(d.width).toBeGreaterThanOrEqual(24);
      expect(d.height).toBeGreaterThanOrEqual(24);
    }
    for (let i = 1; i < all.length; i++) {
      expect(all[i].width).toBeGreaterThan(all[i - 1].width);
      expect(all[i].height).toBeGreaterThan(all[i - 1].height);
      expect(all[i].glyph).toBeGreaterThan(all[i - 1].glyph);
    }
  });

  it("no size reaches past the frame's outline, makes the header row taller, or reaches a collapsed composition's name", async () => {
    const m = await load();
    for (const { dims } of m.COMPOSITION_BUTTON_SIZES) {
      expect(dims.height).toBeGreaterThanOrEqual(m.COMPOSITION_HEADER_ROW);
      expect(dims.height).toBeLessThanOrEqual(m.COMPOSITION_HEADER_ROW + m.COMPOSITION_HEADER_ROOM_ABOVE);
      // Expand stays clear of a collapsed composition's name.
      expect(dims.width).toBeLessThanOrEqual(m.COMPOSITION_EXPAND_MAX_WIDTH);
    }
  });

  it("applies a choice at once and remembers it across page loads", async () => {
    let m = await load();
    m.useCompositionButtonSizeStore.getState().setSize("large");
    expect(m.useCompositionButtonSizeStore.getState().size).toBe("large");
    expect(localStorage.getItem(m.COMPOSITION_BUTTON_SIZE_KEY)).toBe("large");
    m = await load();
    expect(m.useCompositionButtonSizeStore.getState().size).toBe("large");
  });

  it("ignores a stored value it doesn't know, and an unknown choice", async () => {
    localStorage.setItem("psyneuview.graph.compositionButtonSize", "huge");
    const m = await load();
    expect(m.useCompositionButtonSizeStore.getState().size).toBe("medium");
    m.useCompositionButtonSizeStore.getState().setSize("huge" as never);
    expect(m.useCompositionButtonSizeStore.getState().size).toBe("medium");
    expect(m.compositionButtonDims("huge" as never)).toEqual(m.compositionButtonDims("medium"));
  });

  it("stops shrinking at 18, 20 or 24 px on screen by size when zoomed out, and scales normally otherwise", async () => {
    const m = await load();
    expect(m.COMPOSITION_BUTTON_SIZES.map((s) => [s.id, s.dims.minScreen])).toEqual([
      ["small", 18],
      ["medium", 20],
      ["large", 24],
    ]);
    for (const { dims } of m.COMPOSITION_BUTTON_SIZES) {
      // At 100% and zoomed in: as the zoom makes it.
      expect(m.compositionButtonCounterScale(dims.height, 1, dims.minScreen)).toBe(1);
      expect(m.compositionButtonCounterScale(dims.height, 2, dims.minScreen)).toBe(1);
      // EGO fitted, and further out: at least the floor on screen, and not much more.
      for (const zoom of [0.371, 0.2, 0.1]) {
        const onScreen = dims.height * zoom * m.compositionButtonCounterScale(dims.height, zoom, dims.minScreen);
        expect(onScreen).toBeGreaterThanOrEqual(dims.minScreen);
        expect(onScreen).toBeLessThan(dims.minScreen + 0.5);
      }
    }
    expect(m.compositionButtonCounterScale(30, 0, 20)).toBe(1);
  });

  it("Expand reaches the floor zoomed out, growing into its node and never past its edges", async () => {
    const m = await load();
    const node = { width: 120, height: 80 }; // EGO's collapsed EM at 100%
    for (const { dims } of m.COMPOSITION_BUTTON_SIZES) {
      expect(m.expandCounterScale(dims, 1, node)).toBe(1);
      expect(m.expandCounterScale(dims, 2, node)).toBe(1);
      for (const zoom of [0.6, 0.45, 0.371, 0.275, 0.1]) {
        const k = m.expandCounterScale(dims, zoom, node);
        // Inside the node, less the inset all round.
        expect(dims.height * k).toBeLessThanOrEqual(node.height - 2 * m.EXPAND_INSET);
        expect(dims.width * k).toBeLessThanOrEqual(node.width - 2 * m.EXPAND_INSET);
        // At the floor on screen, or as large as the node allows.
        const most = (node.height - 2 * m.EXPAND_INSET) * zoom;
        expect(dims.height * k * zoom).toBeGreaterThanOrEqual(Math.min(dims.minScreen, most) - 0.5);
      }
      // EGO fitted (0.371): every size reaches its floor inside EM.
      expect(dims.height * m.expandCounterScale(dims, 0.371, node) * 0.371).toBeGreaterThanOrEqual(dims.minScreen);
    }
    // No node size known: the floor alone.
    const large = m.compositionButtonDims("large");
    expect(m.expandCounterScale(large, 0.2, {})).toBe(m.compositionButtonCounterScale(large.height, 0.2, large.minScreen));
  });
});
