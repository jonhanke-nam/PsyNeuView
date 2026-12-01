import { beforeEach, describe, expect, it, vi } from "vitest";

// #525: the gap between lines and other nodes, remembered per browser. The
// suite runs on node, not jsdom: stub localStorage, as edgeLineStore.test.ts does.
const stored = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (stored.has(k) ? stored.get(k)! : null),
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
    removeItem: (k: string) => void stored.delete(k),
    clear: () => stored.clear(),
  },
});

async function freshStore() {
  vi.resetModules();
  return import("./lineNodeGapStore");
}

describe("gap between lines and other nodes", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to 8 px", async () => {
    const m = await freshStore();
    expect(m.useLineNodeGapStore.getState().gap).toBe(8);
    expect(m.currentLineNodeGap()).toBe(8);
  });

  it("remembers a choice, kept to whole pixels in 0–24", async () => {
    const m = await freshStore();
    m.useLineNodeGapStore.getState().setGap(16);
    expect(localStorage.getItem(m.LINE_NODE_GAP_KEY)).toBe("16");
    expect((await freshStore()).currentLineNodeGap()).toBe(16);
    m.useLineNodeGapStore.getState().setGap(99);
    expect(m.currentLineNodeGap()).toBe(24);
    m.useLineNodeGapStore.getState().setGap(-3.4);
    expect(m.currentLineNodeGap()).toBe(0);
  });

  it("never gives routed lines less than their usual 20 px", async () => {
    const m = await freshStore();
    expect(m.routerClearance(8)).toBe(20);
    expect(m.routerClearance(0)).toBe(20);
    expect(m.routerClearance(24)).toBe(24);
  });

  it("ignores a stored value that isn't a number", async () => {
    localStorage.setItem("psyneuview.graph.lineNodeGap", "wide");
    expect((await freshStore()).currentLineNodeGap()).toBe(8);
  });
});
