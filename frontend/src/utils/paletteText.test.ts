import { describe, expect, it } from "vitest";
import { ALL_PNL_DEFS } from "@/constants/pnlTypes";
import {
  GROUP_PATHS,
  PLACE_HINTS,
  categoryTooltip,
  displayName,
  itemShown,
  matchesSearch,
  paletteKind,
  rowFullName,
  rowTooltip,
  searchesFavorites,
  shortName,
  shortcutTooltip,
} from "./paletteText";

describe("names (#608 decision 3)", () => {
  it("the tooltip's name is always the class name; a base row says so", () => {
    expect(rowFullName({ type: "ProcessingMechanism" }, true)).toBe("ProcessingMechanism (base)");
    expect(rowFullName({ type: "HypersphericalToCartesian" })).toBe("HypersphericalToCartesian");
  });
  it("a short name drops the kind's suffix and the group's word, with readable spacing", () => {
    const cases: Record<string, string> = {
      TransferMechanism: "Transfer",
      RecurrentTransferMechanism: "Recurrent Transfer",
      LCAMechanism: "LCA",
      KWTAMechanism: "KWTA",
      AGTControlMechanism: "AGT",
      PredictionErrorMechanism: "Prediction Error",
      DDM: "DDM",
      ControlProjection: "Control",
      MaskedMappingProjection: "Masked Mapping",
      Composition: "Composition",
      EMComposition: "EM",
      CompositionFunctionApproximator: "Composition Function Approximator",
      GradientOptimization: "Gradient",
      GridSearch: "Grid Search",
      PECOptimizationFunction: "PEC",
      SimpleIntegrator: "Simple",
      NormalDist: "Normal",
      UniformToNormalDist: "Uniform To Normal",
      LinearTimer: "Linear",
      OneHot: "One Hot",
      UserDefinedFunction: "User Defined",
      TDLearning: "TD",
      ContentAddressableMemory: "Content Addressable",
    };
    for (const [type, short] of Object.entries(cases)) expect(shortName(type), type).toBe(short);
  });
  it("every item has a short name that isn't empty", () => {
    for (const d of ALL_PNL_DEFS) expect(shortName(d.type).trim(), d.type).not.toBe("");
  });
  it("the setting only changes what is shown", () => {
    expect(displayName("TransferMechanism", "full")).toBe("TransferMechanism");
    expect(displayName("TransferMechanism", "short")).toBe("Transfer");
  });
  it("search matches the class name, the short name and the groups alike", () => {
    expect(matchesSearch("TransferMechanism", "TransferMechanism")).toBe(true);
    expect(matchesSearch("TransferMechanism", "transfer")).toBe(true);
    expect(matchesSearch("RecurrentTransferMechanism", "recurrent transfer")).toBe(true);
    // A group's name finds its members: "integrator" finds DDM, in Processing ▸ Integrator.
    expect(GROUP_PATHS.DDM).toEqual(["Mechanisms", "Processing", "Integrator"]);
    expect(matchesSearch("DDM", "integrator")).toBe(true);
    expect(matchesSearch("Linear", "mechanisms")).toBe(false);
  });
  it("Favorites can be searched for in either spelling (decision 11)", () => {
    expect(searchesFavorites("favorite")).toBe(true);
    expect(searchesFavorites("Favourites")).toBe(true);
    expect(searchesFavorites("fav")).toBe(false);
    expect(searchesFavorites("linear")).toBe(false);
  });
});

describe("one tooltip per kind (#626)", () => {
  it("mechanisms and compositions: drag, or click then click the graph", () => {
    expect(paletteKind("TransferMechanism")).toBe("node");
    expect(paletteKind("Composition")).toBe("node");
    expect(rowTooltip({ type: "TransferMechanism" })).toBe(
      "TransferMechanism — drag onto the graph, or click it and then click where it goes",
    );
  });
  it("functions: onto a mechanism", () => {
    expect(paletteKind("Linear")).toBe("function");
    expect(rowTooltip({ type: "Linear" })).toBe("Linear — drag onto a mechanism, or click it and then click a mechanism");
  });
  it("projections: click it, then its two ends (#618), or drag it onto one", () => {
    expect(paletteKind("MappingProjection")).toBe("projection");
    expect(rowTooltip({ type: "MappingProjection" })).toBe(
      "MappingProjection — click it, then click the two nodes it connects (or drag it onto one of them, then click the other)",
    );
  });
  it("advanced items say what usually creates them (#620)", () => {
    const learning = ALL_PNL_DEFS.find((d) => d.type === "LearningMechanism")!;
    expect(rowTooltip(learning)).toMatch(/\. Usually created by Add learning to this pathway…$/);
    const ocm = ALL_PNL_DEFS.find((d) => d.type === "OptimizationControlMechanism")!;
    expect(rowTooltip(ocm)).toMatch(/Usually created by Add a controller to this composition…$/);
    const ems = ALL_PNL_DEFS.find((d) => d.type === "EMStorageMechanism")!;
    expect(rowTooltip(ems)).toMatch(/Created inside an EM Composition$/);
  });
  it("every component in the panel has a kind's hint", () => {
    for (const d of ALL_PNL_DEFS) expect(PLACE_HINTS[paletteKind(d.type)]).toBeTruthy();
  });
  it("strip shortcuts say Favorite or Recent (decision 11), then the same hint", () => {
    expect(shortcutTooltip({ type: "DDM" }, "recent")).toBe(
      "Recent: DDM. Drag onto the graph, or click it and then click where it goes",
    );
    expect(shortcutTooltip({ type: "Linear" }, "favourite")).toBe(
      "Favorite: Linear. Drag onto a mechanism, or click it and then click a mechanism",
    );
  });
  it("a strip category says what it does (decision 1)", () => {
    expect(categoryTooltip("Mechanisms")).toBe("Mechanisms: choose one to add");
  });
});

describe("which items the panel lists (#620)", () => {
  const learning = { type: "LearningMechanism", advanced: "Usually created by Add learning to this pathway…" };
  it("advanced items only with Show advanced components on", () => {
    expect(itemShown(learning, false, {})).toBe(false);
    expect(itemShown(learning, true, {})).toBe(true);
  });
  it("Kohonen and Leabra once the runner has answered; listed (greyed) even when it can't make them", () => {
    expect(itemShown({ type: "LeabraMechanism" }, false, null)).toBe(false);
    expect(itemShown({ type: "LeabraMechanism" }, false, { LeabraMechanism: "Not available: no leabra" })).toBe(true);
    expect(itemShown({ type: "LeabraMechanism" }, false, {})).toBe(true);
    expect(itemShown({ type: "KohonenMechanism" }, false, { KohonenMechanism: "Not available: a PsyNeuLink 0.20 bug" })).toBe(true);
  });
  it("everything else straight away", () => {
    expect(itemShown({ type: "TransferMechanism" }, false, null)).toBe(true);
  });
});
