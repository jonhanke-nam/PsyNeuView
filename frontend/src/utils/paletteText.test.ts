import { describe, expect, it } from "vitest";
import { rowFullName } from "./paletteText";

describe("rowFullName (#622)", () => {
  it("a base row names its class and says it is the base", () => {
    expect(rowFullName({ type: "ProcessingMechanism", label: "Processing" }, true)).toBe("ProcessingMechanism (base)");
  });
  it("a row whose label differs gives the label, then the class", () => {
    expect(rowFullName({ type: "HypersphericalToCartesian", label: "Hyperspherical→Cartesian" })).toBe(
      "Hyperspherical→Cartesian (HypersphericalToCartesian)",
    );
  });
  it("a row whose label is the class gives it once", () => {
    expect(rowFullName({ type: "DDM", label: "DDM" })).toBe("DDM");
    expect(rowFullName({ type: "Composition", label: "" })).toBe("Composition");
  });
});
