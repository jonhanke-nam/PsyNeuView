import { beforeEach, describe, expect, it, vi } from "vitest";

// The suite runs on node, not jsdom (vitest.config.ts): stub localStorage,
// as stripShortcuts.test.ts does.
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
});

// The store reads storage when it loads, so each test loads it afresh.
async function load() {
  vi.resetModules();
  return import("./paletteStore");
}

// #628: the strip's headings and their setting are gone; #608 decision 3's
// names setting took its place in Settings.
describe("Names in the panel (#608 decision 3)", () => {
  beforeEach(() => localStorage.clear());

  it("are PsyNeuLink's class names by default", async () => {
    const { DEFAULT_NAME_MODE, loadNameMode, usePaletteStore } = await load();
    expect(DEFAULT_NAME_MODE).toBe("full");
    expect(loadNameMode()).toBe("full");
    expect(usePaletteStore.getState().nameMode).toBe("full");
  });

  it("keep a stored choice across a reload", async () => {
    const first = await load();
    first.usePaletteStore.getState().setNameMode("short");
    expect(localStorage.getItem(first.NAME_MODE_KEY)).toBe("short");
    expect((await load()).usePaletteStore.getState().nameMode).toBe("short");
  });

  it("ignore anything else stored", async () => {
    localStorage.setItem("psyneuview.components.names", "maybe");
    expect((await load()).loadNameMode()).toBe("full");
  });
});

describe("Icon strip labels (#608 decision 1)", () => {
  beforeEach(() => localStorage.clear());

  it("are off (tooltips only) by default", async () => {
    expect((await load()).usePaletteStore.getState().stripLabels).toBe(false);
  });

  it("are on for anyone who had the old strip headings on, once", async () => {
    localStorage.setItem("psyneuview.components.stripHeadings", "true");
    const { usePaletteStore, STRIP_LABELS_KEY } = await load();
    expect(usePaletteStore.getState().stripLabels).toBe(true);
    expect(localStorage.getItem(STRIP_LABELS_KEY)).toBe("true");
    expect(localStorage.getItem("psyneuview.components.stripHeadings")).toBeNull();
  });

  it("stay off for anyone who had the headings off", async () => {
    localStorage.setItem("psyneuview.components.stripHeadings", "false");
    expect((await load()).usePaletteStore.getState().stripLabels).toBe(false);
  });

  it("keep a stored choice", async () => {
    (await load()).usePaletteStore.getState().setStripLabels(true);
    expect((await load()).usePaletteStore.getState().stripLabels).toBe(true);
  });
});
