import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_EXPANDED_LOOK, EXPANDED_LOOK_KEY, loadExpandedLook, useExpandedLookStore } from "./expandedLookStore";

describe("Appearance ▸ Node outlines ▸ Expanded nodes (#866)", () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the shape by default", () => {
    expect(DEFAULT_EXPANDED_LOOK).toBe("shape");
    expect(loadExpandedLook()).toBe("shape");
  });

  it("remembers a choice of Rounded box", () => {
    useExpandedLookStore.getState().setLook("box");
    expect(localStorage.getItem(EXPANDED_LOOK_KEY)).toBe("box");
    expect(loadExpandedLook()).toBe("box");
  });

  it("ignores a value it doesn't know, and blocked storage", () => {
    localStorage.setItem(EXPANDED_LOOK_KEY, "hexagon");
    expect(loadExpandedLook()).toBe("shape");
    vi.stubGlobal("localStorage", undefined);
    expect(loadExpandedLook()).toBe("shape");
  });
});
