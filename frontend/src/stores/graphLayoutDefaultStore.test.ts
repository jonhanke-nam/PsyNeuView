import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LAYOUT_STYLE,
  LAYOUT_DEFAULT_KEY,
  STANDARD_MIGRATED_KEY,
  STANDARD_NOTICE_KEY,
  isLayoutStyle,
  listedLayoutStyles,
  loadLayoutDefault,
  migrateToStandard,
  useGraphLayoutDefaultStore,
} from "./graphLayoutDefaultStore";

const MODELS_KEY = "psyneuview.graph.layoutStyleByModel";

describe("Appearance ▸ Automatic layout (#19)", () => {
  // The tests run without a browser, so stand in a page's storage.
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
      key: (i: number) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("falls back to the default when storage is blocked", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(loadLayoutDefault()).toBe("layered");
  });

  it("defaults to Standard, PsyNeuView's rows (id layered), since #913", () => {
    expect(DEFAULT_LAYOUT_STYLE).toBe("layered");
    expect(loadLayoutDefault()).toBe("layered");
  });

  it("remembers a choice of Radial", () => {
    useGraphLayoutDefaultStore.getState().setStyle("radial");
    expect(localStorage.getItem(LAYOUT_DEFAULT_KEY)).toBe("radial");
    expect(loadLayoutDefault()).toBe("radial");
  });

  it("ignores a value it doesn't know", () => {
    localStorage.setItem(LAYOUT_DEFAULT_KEY, "spiral");
    expect(loadLayoutDefault()).toBe("layered");
    expect(isLayoutStyle("spiral")).toBe(false);
  });

  it("lists show_graph's arrangement only in Developer mode, with the show_graph tab on, or in use (#913)", () => {
    const ids = (...a: Parameters<typeof listedLayoutStyles>) => listedLayoutStyles(...a).map((s) => s.id);
    expect(ids(false)).toEqual(["layered"]);
    expect(ids(false, [], true)).toEqual(["layered", "showgraph"]);
    expect(ids(false, ["showgraph"])).toEqual(["layered", "showgraph"]);
    expect(ids(true)).toEqual(["layered", "showgraph", "radial", "force"]);
  });
});

describe("the move to Standard (#913)", () => {
  let items: Map<string, string>;
  beforeEach(() => {
    items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
      key: (i: number) => [...items.keys()][i] ?? null,
      get length() {
        return items.size;
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("moves a default and models of show_graph's arrangement to Standard, once, and leaves the notice pending", () => {
    items.set(LAYOUT_DEFAULT_KEY, "showgraph");
    items.set(MODELS_KEY, JSON.stringify({ "/a.py": { style: "showgraph", direction: "LR" }, "/b.py": { style: "radial" } }));
    migrateToStandard();
    expect(items.get(LAYOUT_DEFAULT_KEY)).toBe("layered");
    expect(JSON.parse(items.get(MODELS_KEY)!)).toEqual({ "/a.py": { style: "layered", direction: "LR" }, "/b.py": { style: "radial" } });
    expect(items.get(STANDARD_NOTICE_KEY)).toBe("pending");
    // A choice of show_graph made afterwards (a developer style now) stays.
    items.set(LAYOUT_DEFAULT_KEY, "showgraph");
    items.set(STANDARD_NOTICE_KEY, "shown");
    migrateToStandard();
    expect(items.get(LAYOUT_DEFAULT_KEY)).toBe("showgraph");
    expect(items.get(STANDARD_NOTICE_KEY)).toBe("shown");
  });

  it("tells an earlier user who never chose (show_graph's was their default), and not a new one", () => {
    items.set("psyneuview.graph.ioRows", "layouts");
    migrateToStandard();
    expect(items.get(STANDARD_NOTICE_KEY)).toBe("pending");
    expect(items.has(LAYOUT_DEFAULT_KEY)).toBe(false);

    items.clear();
    migrateToStandard();
    expect(items.get(STANDARD_MIGRATED_KEY)).toBe("1");
    expect(items.has(STANDARD_NOTICE_KEY)).toBe(false);
  });

  it("leaves a default of Radial alone, and says nothing", () => {
    items.set(LAYOUT_DEFAULT_KEY, "radial");
    migrateToStandard();
    expect(items.get(LAYOUT_DEFAULT_KEY)).toBe("radial");
    expect(items.has(STANDARD_NOTICE_KEY)).toBe(false);
  });
});
