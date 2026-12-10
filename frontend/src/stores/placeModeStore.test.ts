import { beforeEach, describe, expect, it } from "vitest";
// The suite runs on node, not jsdom: stub localStorage.
const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  },
});
import { DEFAULT_PLACE_MODE, PLACE_MODE_KEY, keepsPicked, loadPlaceMode, usePlaceModeStore } from "./placeModeStore";

describe("After placing a component (#696)", () => {
  beforeEach(() => localStorage.clear());
  it("keeps placing by default", () => {
    expect(DEFAULT_PLACE_MODE).toBe("keep");
    expect(loadPlaceMode()).toBe("keep");
  });
  it("Keep placing keeps the pick; Place once puts it back unless Option is held", () => {
    expect(keepsPicked("keep", false)).toBe(true);
    expect(keepsPicked("once", false)).toBe(false);
    expect(keepsPicked("once", true)).toBe(true);
  });
  it("is remembered, and a stray stored value falls back to the default", () => {
    usePlaceModeStore.getState().setMode("once");
    expect(localStorage.getItem(PLACE_MODE_KEY)).toBe("once");
    expect(loadPlaceMode()).toBe("once");
    localStorage.setItem(PLACE_MODE_KEY, "sometimes");
    expect(loadPlaceMode()).toBe("keep");
  });
});
