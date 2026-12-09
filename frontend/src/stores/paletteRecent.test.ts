import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import { DEFAULT_RECENT_RULE } from "@/utils/recents";
import { LS_RECENTS, RECENT_MODE_KEY, SESSION_START, SHOW_RECENT_KEY, clampRecentCount, loadRecentRule, loadShowRecent, usePaletteStore } from "./paletteStore";

// A fixed clock, an hour into this session (which began when the page loaded).
const T0 = SESSION_START + 60 * 60_000;

describe("Recently used components in the store (#706)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(T0);
    usePaletteStore.setState({ showRecent: false, recentRule: { ...DEFAULT_RECENT_RULE }, recentLog: [], recentlyUsed: [] });
  });
  afterEach(() => vi.useRealTimers());

  it("Show recently used components is off by default; Recent means the last 3 by default", () => {
    expect(loadShowRecent()).toBe(false);
    expect(loadRecentRule()).toEqual(DEFAULT_RECENT_RULE);
  });

  it("recents are recorded with their time while the setting is off; the list follows the rule", () => {
    const s = usePaletteStore.getState();
    for (const t of ["A", "B", "C", "D"]) {
      s.addRecentlyUsed(t);
      vi.advanceTimersByTime(10 * 60_000);
    }
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["D", "C", "B"]);
    const stored = JSON.parse(localStorage.getItem(LS_RECENTS)!);
    expect(stored[0]).toEqual({ type: "D", at: T0 + 30 * 60_000 });
    // In the last 25 minutes (now T0 + 40 min): D (10 min ago) and C (20 min ago).
    usePaletteStore.getState().setRecentRule({ mode: "time", within: 25, unit: "minutes" });
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["D", "C"]);
    expect(localStorage.getItem(RECENT_MODE_KEY)).toBe("time");
    // Time passes: refreshing drops what has aged out.
    vi.advanceTimersByTime(10 * 60_000);
    usePaletteStore.getState().refreshRecent();
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["D"]);
  });

  it("the last N is 1 to 10; the log keeps 10 whatever N is", () => {
    expect(clampRecentCount(0)).toBe(1);
    expect(clampRecentCount(42)).toBe(10);
    for (let i = 0; i < 12; i++) usePaletteStore.getState().addRecentlyUsed(`T${i}`);
    expect(usePaletteStore.getState().recentLog).toHaveLength(10);
    expect(usePaletteStore.getState().recentlyUsed).toEqual(["T11", "T10", "T9"]);
    usePaletteStore.getState().setRecentRule({ count: 10 });
    expect(usePaletteStore.getState().recentlyUsed).toHaveLength(10);
  });

  it("Clear recent components empties them in every mode", () => {
    for (const mode of ["count", "time", "session"] as const) {
      usePaletteStore.getState().setRecentRule({ mode });
      usePaletteStore.getState().addRecentlyUsed("A");
      expect(usePaletteStore.getState().recentlyUsed, mode).toEqual(["A"]);
      usePaletteStore.getState().clearRecent();
      expect(usePaletteStore.getState().recentlyUsed, mode).toEqual([]);
      expect(localStorage.getItem(LS_RECENTS)).toBe("[]");
    }
    usePaletteStore.getState().setShowRecent(true);
    expect(localStorage.getItem(SHOW_RECENT_KEY)).toBe("true");
  });
});
