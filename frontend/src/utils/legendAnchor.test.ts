import { describe, expect, it } from "vitest";
import {
  clampOffset,
  cornerFloor,
  cornerToward,
  DEFAULT_LEGEND_ANCHOR,
  fitsIn,
  parseAnchor,
  passedThreshold,
  placedBox,
  snapToCorner,
  type LegendAnchor,
} from "./legendAnchor";

/** Where the graph Legend sits (#593): the clamp and snap maths. */
const LEGEND = { w: 200, h: 150 };
const AREA = { w: 1000, h: 600 };

describe("clampOffset: the Legend stays wholly in the graph area", () => {
  it("keeps the anchor's own offset when there is room", () => {
    expect(clampOffset({ corner: "tr", dx: 12, dy: 12 }, LEGEND, AREA)).toEqual({ dx: 12, dy: 12 });
  });

  it("cuts the offset down only as far as keeps it inside", () => {
    const far: LegendAnchor = { corner: "br", dx: 900, dy: 500 };
    expect(clampOffset(far, LEGEND, AREA)).toEqual({ dx: 800, dy: 450 });
    // The area shrinks: still inside, against the far side.
    expect(clampOffset(far, LEGEND, { w: 300, h: 200 })).toEqual({ dx: 100, dy: 50 });
  });

  it("is never below 0, and sits against the corner when it can't fit", () => {
    expect(clampOffset({ corner: "tl", dx: 12, dy: 12 }, LEGEND, { w: 150, h: 100 })).toEqual({ dx: 0, dy: 0 });
  });

  it("puts every corner's box inside the area, whatever its size", () => {
    for (const corner of ["tl", "tr", "bl", "br"] as const) {
      for (const area of [AREA, { w: 260, h: 160 }, { w: 200, h: 150 }]) {
        const b = placedBox({ corner, dx: 40, dy: 40 }, LEGEND, area);
        expect(b.x0, `${corner} ${area.w}`).toBeGreaterThanOrEqual(0);
        expect(b.y0).toBeGreaterThanOrEqual(0);
        expect(b.x1).toBeLessThanOrEqual(area.w);
        expect(b.y1).toBeLessThanOrEqual(area.h);
      }
    }
  });

  it("grows away from its corner: top-right grows down and to the left", () => {
    const b = placedBox({ corner: "tr", dx: 12, dy: 12 }, LEGEND, AREA);
    expect(b).toEqual({ x0: 1000 - 12 - 200, y0: 12, x1: 1000 - 12, y1: 162 });
    const bigger = placedBox({ corner: "tr", dx: 12, dy: 12 }, { w: 300, h: 250 }, AREA);
    expect(bigger.x1).toBe(b.x1);
    expect(bigger.y0).toBe(b.y0);
  });
});

describe("cornerFloor: never over the zoom and fit controls (#55)", () => {
  const controls = { x0: 15, y0: 450, x1: 41, y1: 585 };

  it("keeps the bottom-left Legend past the controls' right edge", () => {
    const floor = cornerFloor("bl", controls);
    expect(floor).toEqual({ dx: 41 + 8, dy: 0 });
    const b = placedBox({ corner: "bl", dx: 12, dy: 12 }, LEGEND, AREA, floor);
    expect(b.x0).toBeGreaterThanOrEqual(controls.x1);
    expect(b.y1).toBe(600 - 12);
    // An offset already past them is kept.
    expect(clampOffset({ corner: "bl", dx: 100, dy: 12 }, LEGEND, AREA, floor)).toEqual({ dx: 100, dy: 12 });
  });

  it("is nothing in the other corners, or with no controls", () => {
    for (const corner of ["tl", "tr", "br"] as const) expect(cornerFloor(corner, controls)).toEqual({ dx: 0, dy: 0 });
    expect(cornerFloor("bl", null)).toEqual({ dx: 0, dy: 0 });
  });

  it("gives way to staying on screen in a narrow area", () => {
    const floor = cornerFloor("bl", controls);
    expect(clampOffset({ corner: "bl", dx: 12, dy: 12 }, LEGEND, { w: 220, h: 600 }, floor)).toEqual({ dx: 20, dy: 12 });
  });
});

describe("fitsIn: folds to its button only when the area is too small", () => {
  it("fits when both sides fit", () => {
    expect(fitsIn(LEGEND, AREA)).toBe(true);
    expect(fitsIn(LEGEND, LEGEND)).toBe(true);
    expect(fitsIn(LEGEND, { w: 199, h: 600 })).toBe(false);
    expect(fitsIn(LEGEND, { w: 1000, h: 149 })).toBe(false);
  });
});

describe("snapToCorner: on drop, the nearest corner, keeping the offset from it", () => {
  const at = (x: number, y: number) => ({ x0: x, y0: y, x1: x + LEGEND.w, y1: y + LEGEND.h });

  it("takes the corner nearest the Legend's middle", () => {
    expect(snapToCorner(at(30, 20), AREA)).toEqual({ corner: "tl", dx: 30, dy: 20 });
    expect(snapToCorner(at(700, 20), AREA)).toEqual({ corner: "tr", dx: 100, dy: 20 });
    expect(snapToCorner(at(30, 400), AREA)).toEqual({ corner: "bl", dx: 30, dy: 50 });
    expect(snapToCorner(at(760, 430), AREA)).toEqual({ corner: "br", dx: 40, dy: 20 });
  });

  it("keeps its place: the snapped anchor draws where it was dropped", () => {
    for (const [x, y] of [[30, 20], [700, 20], [30, 400], [760, 430], [399, 224]]) {
      const anchor = snapToCorner(at(x, y), AREA);
      expect(placedBox(anchor, LEGEND, AREA)).toEqual(at(x, y));
    }
  });

  it("clamps a drop past an edge into the area first", () => {
    expect(snapToCorner(at(-50, -30), AREA)).toEqual({ corner: "tl", dx: 0, dy: 0 });
    expect(snapToCorner(at(950, 590), AREA)).toEqual({ corner: "br", dx: 0, dy: 0 });
  });
});

describe("cornerToward: the arrow keys send it to another corner", () => {
  it("moves along the key's side and keeps the other half", () => {
    expect(cornerToward("tl", "ArrowRight")).toBe("tr");
    expect(cornerToward("tl", "ArrowDown")).toBe("bl");
    expect(cornerToward("br", "ArrowUp")).toBe("tr");
    expect(cornerToward("br", "ArrowLeft")).toBe("bl");
  });

  it("is null when already on that side, or for any other key", () => {
    expect(cornerToward("tl", "ArrowLeft")).toBeNull();
    expect(cornerToward("tl", "ArrowUp")).toBeNull();
    expect(cornerToward("tl", "Enter")).toBeNull();
  });
});

describe("passedThreshold: a press becomes a drag only after a few px", () => {
  it("is a click below the threshold and a drag at it", () => {
    expect(passedThreshold(2, 2)).toBe(false);
    expect(passedThreshold(4, 0)).toBe(true);
    expect(passedThreshold(3, 3)).toBe(true);
  });
});

describe("parseAnchor: a stored anchor", () => {
  it("reads a good one and refuses anything else", () => {
    expect(parseAnchor({ corner: "br", dx: 5, dy: 6 })).toEqual({ corner: "br", dx: 5, dy: 6 });
    expect(parseAnchor({ corner: "middle", dx: 5, dy: 6 })).toBeNull();
    expect(parseAnchor({ corner: "tl", dx: -1, dy: 6 })).toBeNull();
    expect(parseAnchor({ corner: "tl", dx: "5", dy: 6 })).toBeNull();
    expect(parseAnchor(null)).toBeNull();
    // An older stored position (absolute x, y) is not an anchor.
    expect(parseAnchor({ x: 20, y: 20, custom: true })).toBeNull();
  });

  it("defaults to the top-left, where the Legend button has always been", () => {
    expect(DEFAULT_LEGEND_ANCHOR).toEqual({ corner: "tl", dx: 12, dy: 12 });
  });
});
