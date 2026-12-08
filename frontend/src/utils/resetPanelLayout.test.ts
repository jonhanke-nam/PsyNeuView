import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Reset panel layout, the one action behind the Layout menu row and the
 * Settings button: it resets, says what it reset, and the notice's Undo puts
 * the layout back (panel layout isn't in the model's Undo history).
 */
describe("Reset panel layout notice", () => {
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

  it("says what was reset, and its Undo puts the panels back", async () => {
    const { resetPanelLayout } = await import("./resetPanelLayout");
    const { useLayoutStore } = await import("@/stores/layoutStore");
    const { useNotificationStore } = await import("@/stores/notificationStore");
    useLayoutStore.getState().applyPreset("everything");
    resetPanelLayout();
    expect(useLayoutStore.getState().codeVisible).toBe(false);
    const notice = useNotificationStore.getState().notifications[useNotificationStore.getState().notifications.length - 1];
    expect(notice.message).toBe(
      "Panel layout reset: the graph alone at the default sizes, the Legend in the top-left corner, and the Components panel folded to the icon strip.",
    );
    expect(notice.action?.label).toBe("Undo");
    notice.action!.onClick();
    expect(useLayoutStore.getState().codeVisible).toBe(true);
    expect(useLayoutStore.getState().bottomVisible).toBe(true);
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  });

  it("names the Components panel open when it starts open", async () => {
    localStorage.setItem("psyneuview.components.start", "open");
    const { resetPanelLayoutMessage } = await import("./resetPanelLayout");
    expect(resetPanelLayoutMessage()).toContain("the Components panel open.");
  });

  it("names the corner the Legend starts in, as Settings chooses (#593)", async () => {
    localStorage.setItem("psyneuview.graph.legendStartCorner", "tr");
    const { resetPanelLayoutMessage } = await import("./resetPanelLayout");
    expect(resetPanelLayoutMessage()).toContain("the Legend in the top-right corner,");
  });
});
