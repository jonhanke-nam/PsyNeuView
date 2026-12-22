import { afterEach, describe, expect, it } from "vitest";
import { CODE_HANDLE_PLACE_KEY, CODE_HANDLE_PLACES, loadCodeHandlePlace } from "./codeHandlePlaceStore";

// #982: "At the divider" is the default; a saved "with the graph" (#933's
// old default) becomes it, and a saved "Middle of the window" is kept.

// The suite runs on node, not jsdom (vitest.config.ts): stub localStorage.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
});

afterEach(() => localStorage.removeItem(CODE_HANDLE_PLACE_KEY));

describe("the code editor handle setting (#982)", () => {
  it("offers At the divider (the default) and Middle of the window", () => {
    expect(CODE_HANDLE_PLACES.map((o) => o.label)).toEqual(["At the divider (default)", "Middle of the window"]);
    expect(loadCodeHandlePlace()).toBe("divider");
  });

  it("reads a saved 'graph' as the divider and keeps a saved 'window'", () => {
    localStorage.setItem(CODE_HANDLE_PLACE_KEY, "graph");
    expect(loadCodeHandlePlace()).toBe("divider");
    localStorage.setItem(CODE_HANDLE_PLACE_KEY, "window");
    expect(loadCodeHandlePlace()).toBe("window");
  });
});
