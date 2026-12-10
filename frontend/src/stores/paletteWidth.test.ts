/**
 * #718: the open Components panel's width: its limits, how it is remembered,
 * and the reset.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LS_PANEL_WIDTH,
  PANEL_DEFAULT_WIDTH,
  clampPanelWidth,
  loadPanelWidth,
  panelMaxWidth,
} from "./paletteStore";

describe("Components panel width (#718)", () => {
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

  it("is 220 to 480 px, and no more than 40% of the window; the minimum wins", () => {
    expect(panelMaxWidth(1600)).toBe(480);
    expect(panelMaxWidth(1000)).toBe(400);
    expect(panelMaxWidth(400)).toBe(220);
    expect(clampPanelWidth(100, 1600)).toBe(220);
    expect(clampPanelWidth(999, 1600)).toBe(480);
    expect(clampPanelWidth(999, 1000)).toBe(400);
    expect(clampPanelWidth(300.4, 1600)).toBe(300);
    expect(clampPanelWidth(Number.NaN, 1600)).toBe(PANEL_DEFAULT_WIDTH);
  });

  it("starts at 260 with nothing remembered, and brings a remembered one within the limits", () => {
    expect(loadPanelWidth()).toBe(260);
    localStorage.setItem(LS_PANEL_WIDTH, "360");
    expect(loadPanelWidth()).toBe(360);
    localStorage.setItem(LS_PANEL_WIDTH, "9000");
    expect(loadPanelWidth()).toBe(480);
    localStorage.setItem(LS_PANEL_WIDTH, "wide");
    expect(loadPanelWidth()).toBe(260);
  });

  it("remembers a width when told to, not during a drag, and the reset forgets it", async () => {
    const { usePaletteStore } = await import("./paletteStore");
    const s = () => usePaletteStore.getState();
    s().setPanelWidth(340, false);
    expect(s().panelWidth).toBe(340);
    expect(localStorage.getItem(LS_PANEL_WIDTH)).toBeNull();
    s().setPanelWidth(344);
    expect(localStorage.getItem(LS_PANEL_WIDTH)).toBe("344");
    s().resetPanelWidth();
    expect(s().panelWidth).toBe(260);
    expect(localStorage.getItem(LS_PANEL_WIDTH)).toBeNull();
  });
});
