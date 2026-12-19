import { describe, expect, it } from "vitest";
import { SELECT_ARROW_PX, selectShortfall } from "./headerFit";

// #606 B16: an 11 px mono "stroop_reference_basic.py" is 165 px of text; its
// select, padding 2px 4px and a 1 px border, is 196 px wide at its own size.
describe("selectShortfall", () => {
  it("is nothing for a select at its own width", () => {
    expect(selectShortfall(196, 165, 10)).toBe(0);
  });
  it("is how far a squeezed select falls short of its name", () => {
    expect(selectShortfall(90, 165, 10)).toBe(165 + 10 + SELECT_ARROW_PX - 90);
  });
  it("rounds up, so a part-pixel cut still counts", () => {
    expect(selectShortfall(192, 165.2, 10)).toBe(2);
  });
});
