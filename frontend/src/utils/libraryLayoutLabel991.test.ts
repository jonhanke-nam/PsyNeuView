import { describe, expect, it, vi } from "vitest";
import {
  layoutRows,
  LIBRARY_LAYOUT_NAME,
  MY_LAYOUT_NAME,
  needsFirstNameFor,
  nextMyLayoutName,
  rowsButtonText,
} from "./customLayouts";
import type { SidecarView } from "./sidecarApi";

// #991: "Library layout" in Custom ▾ is only ever the layout PsyNeuView
// ships; a user's own saved positions are "My layout" until named.

vi.hoisted(() => {
  const data = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
});

type L = { name: string; token?: string; label?: string; active?: boolean };
const view = (layouts: L[]) =>
  ({
    layouts: layouts.map((l) => ({ active: false, token: l.name, ...l })),
    activeLayout: layouts.find((l) => l.active)?.name ?? null,
  }) as unknown as SidecarView;
const shipped = (libraryToken: string | null) => ({ shipped: true, libraryToken });

describe("Custom ▾'s layouts (#991)", () => {
  it("a hand-moved first file is My layout, and the shipped Library layout is listed too", () => {
    // The owner's case: the default file holds positions of their own.
    const rows = layoutRows(view([{ name: "Default", active: true }]), shipped(null));
    expect(rows.map((r) => [r.label, r.library, r.active])).toEqual([
      [LIBRARY_LAYOUT_NAME, true, false],
      [MY_LAYOUT_NAME, false, true],
    ]);
    expect(rows[0].entry).toBeNull();
    expect(rowsButtonText(rows)).toBe("Custom: My layout");
  });

  it("a user's file labelled Library layout by an older version is still My layout", () => {
    const rows = layoutRows(view([{ name: "Default", label: LIBRARY_LAYOUT_NAME, active: true }]), shipped(null));
    expect(rows.map((r) => r.label)).toEqual([LIBRARY_LAYOUT_NAME, MY_LAYOUT_NAME]);
  });

  it("a file equal to the shipped layout is the Library layout, and no layout of the user's own", () => {
    const rows = layoutRows(view([{ name: "Default", active: true }]), shipped("Default"));
    expect(rows.map((r) => [r.label, r.library])).toEqual([[LIBRARY_LAYOUT_NAME, true]]);
    expect(rowsButtonText(rows)).toBe("Custom");
  });

  it("the Library layout written to a file of its own is listed once, first", () => {
    const rows = layoutRows(
      view([{ name: "Default" }, { name: "Library", label: LIBRARY_LAYOUT_NAME, active: true }, { name: "talk", label: "Talk" }]),
      shipped("Library"),
    );
    expect(rows.map((r) => r.label)).toEqual([LIBRARY_LAYOUT_NAME, MY_LAYOUT_NAME, "Talk"]);
    expect(rowsButtonText(rows)).toBe("Custom: Library layout");
  });

  it("a model with no Library layout keeps its words", () => {
    const rows = layoutRows(view([{ name: "Default", active: true }, { name: "talk", label: "Talk" }]), { shipped: false });
    expect(rows.map((r) => r.label)).toEqual(["Original", "Talk"]);
  });

  it("a move on the Library layout makes My layout, then My layout 2", () => {
    expect(nextMyLayoutName([LIBRARY_LAYOUT_NAME])).toBe(MY_LAYOUT_NAME);
    expect(nextMyLayoutName([LIBRARY_LAYOUT_NAME, "my layout"])).toBe("My layout 2");
  });

  it("the Library layout is never asked to be named; the user's only layout is", () => {
    expect(needsFirstNameFor(view([{ name: "Default", active: true }]), shipped("Default"))).toBe(false);
    expect(needsFirstNameFor(view([{ name: "Default", active: true }]), shipped(null))).toBe(true);
    expect(needsFirstNameFor(view([{ name: "Default", label: "Poster", active: true }]), shipped(null))).toBe(false);
  });
});
