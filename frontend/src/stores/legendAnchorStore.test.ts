import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Where the Legend sits (#593): the "Legend starts in" setting, and a place
 * the person dragged it to, which wins until a reset.
 */
describe("legend anchor store", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  const fresh = async () => (await import("./legendAnchorStore")).useLegendAnchorStore;

  it("starts in the top left by default", async () => {
    const s = await fresh();
    expect(s.getState().anchor).toEqual({ corner: "tl", dx: 12, dy: 12 });
    expect(s.getState().placed).toBeNull();
  });

  it("moves a Legend nobody has moved to the chosen corner at once, and remembers the choice", async () => {
    const s = await fresh();
    s.getState().setStartCorner("tr");
    expect(s.getState().anchor).toEqual({ corner: "tr", dx: 12, dy: 12 });
    expect((await fresh()).getState().anchor.corner).toBe("tr");
  });

  it("keeps a dragged Legend's place over a setting change, until a reset", async () => {
    const s = await fresh();
    s.getState().setAnchor({ corner: "br", dx: 40, dy: 30 });
    s.getState().setStartCorner("tr");
    expect(s.getState().anchor).toEqual({ corner: "br", dx: 40, dy: 30 });
    // Over a reload too.
    const again = await fresh();
    expect(again.getState().anchor).toEqual({ corner: "br", dx: 40, dy: 30 });
    again.getState().reset();
    expect(again.getState().anchor).toEqual({ corner: "tr", dx: 12, dy: 12 });
    expect(localStorage.getItem("psyneuview.graph.legendAnchor")).toBeNull();
  });

  it("ignores a stored corner that isn't one", async () => {
    localStorage.setItem("psyneuview.graph.legendStartCorner", "middle");
    expect((await fresh()).getState().anchor.corner).toBe("tl");
  });
});
