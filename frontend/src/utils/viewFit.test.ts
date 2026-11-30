import { describe, expect, it } from "vitest";
import { FIT_SETTLE_MS, fitShownGraph, noteGraphShown, noteUserViewMove, registerViewFit } from "./viewFit";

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
