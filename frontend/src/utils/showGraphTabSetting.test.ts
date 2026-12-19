/**
 * #856: the show_graph tab's developer's setting, where it starts, and the
 * one-time notice that it moved.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decideShowGraphTabStart,
  hasEarlierPsyNeuViewKeys,
  loadShowGraphTab,
  readNoticeState,
  SHOW_GRAPH_NOTICE_KEY,
  SHOW_GRAPH_TAB_KEY,
} from "./showGraphTabSetting";

/** A Storage stand-in with the parts the code uses. */
function fakeStorage(entries: Record<string, string> = {}) {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    map,
  };
}

describe("where the setting starts (#856)", () => {
  it("a new install: off, and no notice, ever", () => {
    const s = fakeStorage();
    expect(decideShowGraphTabStart(s)).toBe("none");
    expect(loadShowGraphTab(s)).toBe(false);
    // Decided once: what this launch saves later doesn't make it an existing user.
    s.setItem("psyneuview.layout.bottomDock", "bottom");
    expect(decideShowGraphTabStart(s)).toBe("none");
  });

  it("an existing user: the tab stays on, and the notice once", () => {
    // Whether they had opened the tab was never recorded, so every existing
    // user keeps it (owner's decision, 2026-12-19).
    const s = fakeStorage({ psyneuview_ui_prefs_fontScale: "1.1", "psyneuview.orientation.offer": "never" });
    expect(decideShowGraphTabStart(s)).toBe("pending");
    expect(loadShowGraphTab(s)).toBe(true);
    expect(s.getItem(SHOW_GRAPH_NOTICE_KEY)).toBe("pending");
    // Decided once: turned off later, it stays off at the next start.
    s.setItem(SHOW_GRAPH_TAB_KEY, "false");
    expect(decideShowGraphTabStart(s)).toBe("pending");
    expect(loadShowGraphTab(s)).toBe(false);
  });

  it("an existing user's earlier explicit choice is kept, even off", () => {
    const s = fakeStorage({ "psyneuview.orientation.offer": "never", [SHOW_GRAPH_TAB_KEY]: "false" });
    expect(decideShowGraphTabStart(s)).toBe("pending");
    expect(loadShowGraphTab(s)).toBe(false);
  });

  it("counts every spelling PsyNeuView's keys have had, and nothing else", () => {
    for (const key of ["psyneuview.x", "psyneuview_ui_prefs", "psyneuview-gsc-legend", "psynewview_ui_prefs", "psynewview-x"]) {
      expect(hasEarlierPsyNeuViewKeys(fakeStorage({ [key]: "1" })), key).toBe(true);
    }
    expect(hasEarlierPsyNeuViewKeys(fakeStorage({ "other-app.setting": "1" }))).toBe(false);
    // Its own keys are not evidence of an earlier version.
    expect(hasEarlierPsyNeuViewKeys(fakeStorage({ [SHOW_GRAPH_TAB_KEY]: "true", [SHOW_GRAPH_NOTICE_KEY]: "none" }))).toBe(false);
  });

  it("keeps a choice already made", () => {
    const s = fakeStorage({ [SHOW_GRAPH_TAB_KEY]: "true", [SHOW_GRAPH_NOTICE_KEY]: "seen", "psyneuview.x": "1" });
    expect(decideShowGraphTabStart(s)).toBe("seen");
    expect(loadShowGraphTab(s)).toBe(true);
  });

  it("blocked storage: off, and no notice", () => {
    const blocked = {
      get length(): number {
        throw new Error("blocked");
      },
      key: () => {
        throw new Error("blocked");
      },
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(decideShowGraphTabStart(blocked)).toBe("none");
    expect(loadShowGraphTab(blocked)).toBe(false);
    expect(readNoticeState(blocked)).toBe(null);
  });
});

describe("the store (#856)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  async function storeWith(entries: Record<string, string>) {
    const s = fakeStorage(entries);
    vi.stubGlobal("localStorage", s);
    vi.resetModules();
    const { useShowGraphTabStore } = await import("@/stores/showGraphTabStore");
    return { s, store: useShowGraphTabStore };
  }

  it("the notice, once dismissed, never comes back", async () => {
    const { s, store } = await storeWith({ "psyneuview.orientation.offer": "never" });
    expect(store.getState().notice).toBe("pending");
    store.getState().dismissNotice();
    expect(store.getState().notice).toBe("seen");
    expect(s.getItem(SHOW_GRAPH_NOTICE_KEY)).toBe("seen");
    // The next launch.
    vi.resetModules();
    const again = (await import("@/stores/showGraphTabStore")).useShowGraphTabStore;
    expect(again.getState().notice).toBe("seen");
  });

  it("an existing user's store starts with the tab on", async () => {
    const { store } = await storeWith({ "psyneuview.orientation.offer": "never" });
    expect(store.getState().shown).toBe(true);
    expect(store.getState().notice).toBe("pending");
  });

  it("a new install never gets the notice", async () => {
    const { store } = await storeWith({});
    expect(store.getState().notice).toBe("none");
    expect(store.getState().shown).toBe(false);
  });

  it("turning the setting on is kept", async () => {
    const { s, store } = await storeWith({});
    store.getState().setShown(true);
    expect(store.getState().shown).toBe(true);
    expect(s.getItem(SHOW_GRAPH_TAB_KEY)).toBe("true");
  });
});
