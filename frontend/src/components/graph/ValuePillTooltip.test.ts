import { describe, expect, it } from "vitest";
import { placePillTooltip } from "./ValuePillTooltip";

// #609 B4: the pill's tooltip is drawn over the window, below the pill, or
// above it when the pill is near the window's foot (on Stroop With Labels the
// canvas used to cut it off), and kept inside the window.
describe("where the value pill's tooltip goes", () => {
  const view = { w: 1000, h: 800 };
  const size = { w: 200, h: 80 };

  it("hangs centred under the pill when there is room", () => {
    const at = placePillTooltip({ left: 400, right: 500, top: 300, bottom: 320 }, size, view);
    expect(at).toEqual({ left: 350, top: 326, above: false });
  });

  it("goes above a pill near the window's foot", () => {
    const at = placePillTooltip({ left: 400, right: 500, top: 740, bottom: 760 }, size, view);
    expect(at.above).toBe(true);
    expect(at.top).toBe(740 - 6 - 80);
  });

  it("slides in from the window's sides", () => {
    expect(placePillTooltip({ left: 0, right: 20, top: 100, bottom: 120 }, size, view).left).toBe(8);
    expect(placePillTooltip({ left: 980, right: 1000, top: 100, bottom: 120 }, size, view).left).toBe(1000 - 200 - 8);
  });
});
