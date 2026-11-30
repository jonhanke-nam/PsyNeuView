import { describe, expect, it } from "vitest";
import { expandMultiPort, resolveValueLabel, type ModelLabels } from "./labels";

// #459: the element-names file's `value_labels` key (#564) became
// `value_element_names`, since PsyNeuLink's labels own the word. Old files
// keep working: the old key is still read, and the new one wins.
describe("value element names (#564, renamed for #459)", () => {
  it("reads the new value_element_names key", () => {
    const labels: ModelLabels = { LC: { value_element_names: ["gain", "v"] } };
    expect(resolveValueLabel(labels, "LC", 0)).toBe("gain");
    expect(resolveValueLabel(labels, "LC", 1)).toBe("v");
  });

  it("still reads the old value_labels key", () => {
    const labels: ModelLabels = { LC: { value_labels: ["gain", "v"] } };
    expect(resolveValueLabel(labels, "LC", 1)).toBe("v");
  });

  it("prefers the new key when both are present", () => {
    const labels: ModelLabels = { LC: { value_element_names: ["new"], value_labels: ["old"] } };
    expect(resolveValueLabel(labels, "LC", 0)).toBe("new");
  });

  it("names the Run panel's value rows from either key", () => {
    const value = [[1], [2]];
    for (const labels of [
      { LC: { value_element_names: ["gain", "v"] } },
      { LC: { value_labels: ["gain", "v"] } },
    ] as ModelLabels[]) {
      const rows = expandMultiPort(value, undefined, "LC", labels);
      expect(rows?.map((r) => r.displayName)).toEqual(["gain", "v"]);
    }
  });
});
