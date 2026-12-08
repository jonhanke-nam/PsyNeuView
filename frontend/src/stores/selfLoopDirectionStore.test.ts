import { beforeEach, describe, expect, it, vi } from "vitest";

// #597: which way a self-loop travels, remembered per browser. The suite runs
// on node, not jsdom: stub localStorage, as lineNodeGapStore.test.ts does.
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
  return import("./selfLoopDirectionStore");
}

describe("self-loop direction", () => {
  beforeEach(() => localStorage.clear());

  it("is downward by default", async () => {
    const m = await freshStore();
    expect(m.useSelfLoopDirectionStore.getState().direction).toBe("down");
  });

  it("remembers upward, and ignores anything else", async () => {
    let m = await freshStore();
    m.useSelfLoopDirectionStore.getState().setDirection("up");
    expect(localStorage.getItem(m.SELF_LOOP_DIRECTION_KEY)).toBe("up");
    m = await freshStore();
    expect(m.useSelfLoopDirectionStore.getState().direction).toBe("up");
    m.useSelfLoopDirectionStore.getState().setDirection("sideways" as never);
    expect(m.useSelfLoopDirectionStore.getState().direction).toBe("up");
    localStorage.setItem(m.SELF_LOOP_DIRECTION_KEY, "left");
    m = await freshStore();
    expect(m.useSelfLoopDirectionStore.getState().direction).toBe("down");
  });
});
