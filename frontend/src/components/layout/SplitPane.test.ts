/**
 * Where a split's edge tab sits (#980): on the divider between two panes,
 * half on each side, open and collapsed; hanging inward only on the window's
 * edge. The browser check is e2e/panel-edge-handles-centred.spec.ts.
 */
import { describe, expect, it } from "vitest";

import { splitTabPlacement } from "./SplitPane";

describe("splitTabPlacement (#980)", () => {
  it("both panes open: centred on the divider, no gutter, no window edge", () => {
    for (const row of [true, false]) {
      for (const collapsible of ["first", "second"] as const) {
        const p = splitTabPlacement({ row, collapsible, firstVisible: true, secondVisible: true, collapsedGutter: 16 });
        expect(p).toEqual({ gutter: 0, at: undefined, side: "center", handleStyle: undefined });
      }
    }
  });

  it("collapsed into a gutter: the line runs down the gutter's middle and the tab is centred on it", () => {
    // The code editor (first, side by side), collapsed.
    expect(
      splitTabPlacement({ row: true, collapsible: "first", firstVisible: false, secondVisible: true, collapsedGutter: 16 }),
    ).toEqual({ gutter: 16, at: undefined, side: "center", handleStyle: { left: "50%" } });
    // The bottom panel (second, stacked), collapsed.
    expect(
      splitTabPlacement({ row: false, collapsible: "second", firstVisible: true, secondVisible: false, collapsedGutter: 16 }),
    ).toEqual({ gutter: 16, at: undefined, side: "center", handleStyle: { top: "50%" } });
  });

  it("the other pane hidden: on the window's edge, the tab hangs inward (#530)", () => {
    // The graph hidden: the bottom panel's handle is at the split's start.
    expect(
      splitTabPlacement({ row: false, collapsible: "second", firstVisible: false, secondVisible: true, collapsedGutter: 16 }),
    ).toMatchObject({ gutter: 0, at: "start", side: "after" });
    // Collapsed with no gutter: the handle is at the split's end.
    expect(
      splitTabPlacement({ row: false, collapsible: "second", firstVisible: true, secondVisible: false }),
    ).toMatchObject({ gutter: 0, at: "end", side: "before" });
  });

  it("a caller's tabSide wins between two panes, not on the window's edge", () => {
    expect(
      splitTabPlacement({ row: true, collapsible: "first", firstVisible: true, secondVisible: true, tabSide: "after" }).side,
    ).toBe("after");
    expect(
      splitTabPlacement({ row: true, collapsible: "first", firstVisible: false, secondVisible: true, tabSide: "before" }).side,
    ).toBe("after");
  });
});
