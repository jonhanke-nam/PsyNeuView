import { describe, expect, it } from "vitest";
import { ALL_PNL_DEFS } from "@/constants/pnlTypes";
import { PLACE_HINTS, itemShown, paletteKind, rowFullName, rowTooltip, shortcutTooltip } from "./paletteText";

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

describe("one tooltip per kind (#626)", () => {
  it("mechanisms and compositions: drag, or click then click the graph", () => {
    expect(paletteKind("TransferMechanism")).toBe("node");
    expect(paletteKind("Composition")).toBe("node");
    expect(rowTooltip({ type: "TransferMechanism", label: "Transfer" })).toBe(
      "Transfer (TransferMechanism) — drag onto the graph, or click it and then click where it goes",
    );
    expect(rowTooltip({ type: "Composition", label: "Composition" })).toBe(
      "Composition — drag onto the graph, or click it and then click where it goes",
    );
  });
  it("functions: onto a mechanism", () => {
    expect(paletteKind("Linear")).toBe("function");
    expect(rowTooltip({ type: "Linear", label: "Linear" })).toBe(
      "Linear — drag onto a mechanism, or click it and then click a mechanism",
    );
  });
  it("projections: click it, then its two ends (#618), or drag it onto one", () => {
    expect(paletteKind("MappingProjection")).toBe("projection");
    const t = rowTooltip({ type: "MappingProjection", label: "Mapping" });
    expect(t).toBe(
      "Mapping (MappingProjection) — click it, then click the two nodes it connects (or drag it onto one of them, then click the other)",
    );
  });
  it("developer-only items say why they are listed (#620)", () => {
    expect(rowTooltip({ type: "LearningMechanism", label: "Learning", developerOnly: true })).toMatch(
      /Developer is on: a model normally creates this itself/,
    );
  });
  it("ports: go on a mechanism, nothing more promised", () => {
    expect(paletteKind("InputPort")).toBe("port");
    expect(rowTooltip({ type: "InputPort", label: "Input Port" })).toMatch(/belongs to a mechanism/);
    expect(rowTooltip({ type: "InputPort", label: "Input Port" })).not.toMatch(/graph/);
  });
  it("every component in the panel has a kind's hint", () => {
    for (const d of ALL_PNL_DEFS) expect(PLACE_HINTS[paletteKind(d.type)]).toBeTruthy();
  });
  it("strip shortcuts say which shortcut, then the same hint", () => {
    expect(shortcutTooltip({ type: "DDM", label: "DDM" }, "recent")).toBe(
      "Recently used: DDM. Drag onto the graph, or click it and then click where it goes",
    );
    expect(shortcutTooltip({ type: "Linear", label: "Linear" }, "favourite")).toBe(
      "Favourite: Linear. Drag onto a mechanism, or click it and then click a mechanism",
    );
  });
});

describe("which items the panel lists (#620, #621)", () => {
  const learning = { type: "LearningMechanism", developerOnly: true };
  it("developer-only items only with Developer on", () => {
    expect(itemShown(learning, false, {})).toBe(false);
    expect(itemShown(learning, true, {})).toBe(true);
  });
  it("Angle, Kohonen and Leabra only once the runner says PsyNeuLink can make them", () => {
    expect(itemShown({ type: "Angle" }, false, null)).toBe(false);
    expect(itemShown({ type: "Angle" }, false, { Angle: "not exported" })).toBe(false);
    expect(itemShown({ type: "Angle" }, false, {})).toBe(true);
    expect(itemShown({ type: "KohonenMechanism" }, false, { KohonenMechanism: "fails" })).toBe(false);
  });
  it("everything else straight away", () => {
    expect(itemShown({ type: "TransferMechanism" }, false, null)).toBe(true);
  });
});
