import { describe, expect, it } from "vitest";
import { compositionCount, modelParts } from "./modelParts";

const mech = (name: string, type = "TransferMechanism") => ({ kind: "mechanism", name, varName: name.toLowerCase(), type });
const proj = (name: string, from: string, to: string) => ({ name, type: "MappingProjection", sender: { mechanism: from }, receiver: { mechanism: to } });

describe("modelParts (#865)", () => {
  it("nests a composition inside its parent and lists every part once", () => {
    const inner = { kind: "composition", varName: "inner", name: "INNER", compositionType: "Composition", nodes: [mech("C")], projections: [] };
    const outer = {
      kind: "composition", varName: "outer", name: "OUTER-1", compositionType: "Composition",
      nodes: [mech("A"), mech("B"), inner], projections: [proj("A to B", "A", "B"), proj("B to INNER", "B", "INNER")],
    };
    // The nested one also comes back as its own entry, as a module-level composition does.
    const parts = modelParts([outer, inner]);
    expect(parts.compositions.map((c) => c.name)).toEqual(["OUTER"]);
    expect(parts.compositions[0].graphName).toBe("OUTER-1");
    expect(parts.compositions[0].children.map((c) => c.name)).toEqual(["INNER"]);
    expect(compositionCount(parts)).toBe(2);
    expect(parts.mechanisms.map((m) => m.name)).toEqual(["A", "B", "C"]);
    expect(parts.projections.map((p) => `${p.from} → ${p.to}`)).toEqual(["A → B", "B → INNER"]);
  });

  it("finds the nesting from childCompositions in the nested view", () => {
    const inner = { kind: "composition", varName: "inner", name: "INNER", nodes: [mech("C")], projections: [] };
    const outer = { kind: "composition", varName: "outer", name: "OUTER", nodes: [mech("A"), mech("C")], childCompositions: ["INNER"], projections: [] };
    const parts = modelParts([outer, inner]);
    expect(parts.compositions).toHaveLength(1);
    expect(parts.compositions[0].children.map((c) => c.name)).toEqual(["INNER"]);
    expect(parts.mechanisms.map((m) => m.name)).toEqual(["A", "C"]);
  });

  it("is empty with no model", () => {
    expect(modelParts(undefined)).toEqual({ compositions: [], mechanisms: [], projections: [] });
  });
});
