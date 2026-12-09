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
import { RECENT_COUNT_KEY, SHOW_RECENT_KEY, clampRecentCount, loadRecentCount, loadShowRecent, usePaletteStore } from "./paletteStore";

describe("Recently used components (#706)", () => {
  beforeEach(() => {
    localStorage.clear();
    usePaletteStore.setState({ showRecent: false, recentCount: 3, recentlyUsed: [] });
  });

  it("Show recently used components is off by default; keep 3 by default", () => {
    expect(loadShowRecent()).toBe(false);
    expect(loadRecentCount()).toBe(3);
  });

  it("recents are recorded while the setting is off, newest first, up to the count", () => {
    const s = usePaletteStore.getState();
    for (const t of ["A", "B", "C", "D"]) s.addRecentlyUsed(t);
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["D", "C", "B"]);
  });

  it("How many to keep is 1 to 10; lowering it forgets the older ones", () => {
    expect(clampRecentCount(0)).toBe(1);
    expect(clampRecentCount(42)).toBe(10);
    const s = usePaletteStore.getState();
    s.setRecentCount(10);
    for (const t of ["A", "B", "C", "D", "E"]) usePaletteStore.getState().addRecentlyUsed(t);
    expect(usePaletteStore.getState().recentlyUsed).toHaveLength(5);
    usePaletteStore.getState().setRecentCount(2);
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["E", "D"]);
    expect(localStorage.getItem(RECENT_COUNT_KEY)).toBe("2");
  });

  it("Clear recent components empties them; the setting is stored", () => {
    usePaletteStore.getState().addRecentlyUsed("A");
    usePaletteStore.getState().clearRecent();
    expect(usePaletteStore.getState().recentlyUsed).toEqual([]);
    usePaletteStore.getState().setShowRecent(true);
    expect(localStorage.getItem(SHOW_RECENT_KEY)).toBe("true");
  });
});
