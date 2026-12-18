import { describe, expect, it } from "vitest";
import { EXPANDED_CLEARANCE, ROUNDED_BOX_RADIUS, expandedBoxFor } from "./nodeBox";

describe("an expanded node as a rounded box (#866)", () => {
  const content = { width: 180, height: 120 };
  const outline = 8;

  it("is narrower than the circle that holds the same text", () => {
    const box = expandedBoxFor(content, "roundedbox", outline);
    const circle = expandedBoxFor(content, "doublecircle", outline);
    expect(box.width).toBeLessThan(circle.width);
    expect(box.height).toBeLessThan(circle.height);
  });

  it("keeps the text's corners inside the rounded corners, with the clearance", () => {
    const box = expandedBoxFor(content, "roundedbox", outline);
    // The inside of the outline: a box `outline` in, its corners of radius r - outline.
    const r = ROUNDED_BOX_RADIUS - outline;
    const halfW = box.width / 2 - outline, halfH = box.height / 2 - outline;
    // The text's corner, relative to the centre of the inner corner's arc.
    const cx = content.width / 2 + EXPANDED_CLEARANCE - (halfW - r);
    const cy = content.height / 2 + EXPANDED_CLEARANCE - (halfH - r);
    expect(cx <= 0 || cy <= 0 || Math.hypot(cx, cy) <= r).toBe(true);
    expect(content.width / 2 + EXPANDED_CLEARANCE).toBeLessThanOrEqual(halfW);
    expect(content.height / 2 + EXPANDED_CLEARANCE).toBeLessThanOrEqual(halfH);
  });
});
