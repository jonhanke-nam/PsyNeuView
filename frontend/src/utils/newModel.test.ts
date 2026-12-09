import { describe, expect, it } from "vitest";

import { newModelNameProblem, newModelSource, suggestNewModelName } from "./newModel";

describe("a new model (#704)", () => {
  it("starts blank: one empty Composition named after it, and no nodes", () => {
    const src = newModelSource("new_model_1", "0.19.1.0");
    expect(src).toContain("# Model: new_model_1");
    expect(src).toContain("import psyneulink as pnl");
    expect(src).toContain("new_model_1 = pnl.Composition(name='new_model_1')");
    expect(src).not.toMatch(/TransferMechanism|MappingProjection|add_node|add_projection/);
    // The banners stay, so the first component placed lands under its own.
    expect(src.indexOf("# Mechanisms")).toBeLessThan(src.indexOf("# Projections"));
    expect(src.indexOf("# Projections")).toBeLessThan(src.indexOf("# Compositions"));
  });

  it("Simple pathway is the two-node starter it used to be", () => {
    const src = newModelSource("demo", "x", "pathway");
    expect(src).toContain("name='input_node'");
    expect(src).toContain("name='output_node'");
    expect(src).toContain("demo.add_node(input_node)\ndemo.add_node(output_node)\ndemo.add_projection(input_to_output)\n");
    // A walkthrough replaces this text exactly (orientation-editing).
    expect(src).toContain("    function=pnl.Linear(),\n    name='output_node'\n");
  });

  it("suggests new_model_N, the first number not taken", () => {
    expect(suggestNewModelName([])).toBe("new_model_1");
    expect(suggestNewModelName(["new_model_1"])).toBe("new_model_2");
    expect(suggestNewModelName(["new_model_1", "new_model_3"])).toBe("new_model_2");
  });

  it("takes only a Python name that isn't taken", () => {
    expect(newModelNameProblem("new_model_1", [])).toBeNull();
    expect(newModelNameProblem("new_model_1", ["new_model_1"])).toMatch(/already in this folder/);
    expect(newModelNameProblem("", [])).toMatch(/Enter a name/);
    expect(newModelNameProblem("2nd", [])).toMatch(/start with a digit/);
    expect(newModelNameProblem("my model", [])).toMatch(/letters, digits and underscores/);
    expect(newModelNameProblem("class", [])).toMatch(/keyword/);
    expect(newModelNameProblem("pnl", [])).toMatch(/import/);
  });
});
