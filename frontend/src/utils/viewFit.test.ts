import { describe, expect, it } from "vitest";
import { FIT_SETTLE_MS, fitShownGraph, noteGraphShown, noteUserViewMove, registerViewFit, userViewMoveCount } from "./viewFit";

describe("viewFit (#501)", () => {
  it("fits a layout asked for while the shown graph settled, until the user moves the view", () => {
    let fits = 0;
    const off = registerViewFit(() => fits++);
    noteGraphShown("model-a", 1000);
    expect(fitShownGraph(1000 + FIT_SETTLE_MS + 5)).toBe(false); // asked later: an edit
    expect(fitShownGraph(1200)).toBe(true);
    expect(fits).toBe(1);
    noteUserViewMove();
    expect(fitShownGraph(1200)).toBe(false);
    noteGraphShown("model-b", 5000);
    expect(fitShownGraph(4900)).toBe(true); // asked just before the canvas noted it
    off();
    expect(fitShownGraph(5000)).toBe(false);
  });
});

describe("viewFit after a layout switch (#895)", () => {
  it("fits a show_graph answer asked for before the graph was shown again", () => {
    let fits = 0;
    const off = registerViewFit(() => fits++);
    // Asked for while the graph was in Custom; the switch to Auto shows it
    // again a minute later, and the answer lands after that.
    noteGraphShown("switched-to-auto", 61_000);
    expect(fitShownGraph(1_000)).toBe(true);
    // An edit made after the graph settled still leaves the view alone.
    expect(fitShownGraph(61_000 + FIT_SETTLE_MS + 1)).toBe(false);
    // A pan or zoom since the switch: the view is the user's.
    noteUserViewMove();
    expect(fitShownGraph(1_000)).toBe(false);
    expect(fits).toBe(1);
    off();
  });

  it("counts the user's pans and zooms", () => {
    const before = userViewMoveCount();
    noteUserViewMove();
    expect(userViewMoveCount()).toBe(before + 1);
  });
});
