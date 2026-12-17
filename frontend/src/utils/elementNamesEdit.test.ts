/** Naming the elements of a port's value in the Inspector (#827). */
import { describe, expect, it } from "vitest";
import { formatDelta, formatLabeledValue, labeledValueLines, resolveInputLabels, resolveOutputLabels, withPortElementNames, type ModelLabels } from "./labels";

const file: ModelLabels = {
  color_input: { element_names: ["red_ink", "green_ink"], output_ports: { "OutputPort-0": { display_name: "Out" } } },
  other: { element_names: ["x"] },
} as ModelLabels;

describe("withPortElementNames", () => {
  it("writes under the port, which wins over the shorthand, and keeps the rest", () => {
    const next = withPortElementNames(file, "color_input", "input", "InputPort-0", [" red ", "green"]);
    expect(resolveInputLabels(next, "color_input", "InputPort-0")).toEqual(["red", "green"]);
    // The output port keeps the shorthand, and its display name.
    expect(resolveOutputLabels(next, "color_input", "OutputPort-0")).toEqual(["red_ink", "green_ink"]);
    expect((next as any).color_input.output_ports["OutputPort-0"].display_name).toBe("Out");
    expect((next as any).other).toEqual({ element_names: ["x"] });
    // The file given is not changed.
    expect((file as any).color_input.input_ports).toBeUndefined();
  });

  it("keeps a blank name's place, and all blank takes the port's entry out", () => {
    const some = withPortElementNames(null, "n", "output", "OutputPort-0", ["", "b"]);
    expect((some as any).n.output_ports["OutputPort-0"].element_names).toEqual(["", "b"]);
    expect(withPortElementNames(some, "n", "output", "OutputPort-0", ["", " "])).toEqual({});
  });

  it("finds a node written without its number, as the resolver does", () => {
    const next = withPortElementNames(file, "other-1", "input", "InputPort-0", ["y"]);
    expect(Object.keys(next)).not.toContain("other-1");
    expect(resolveInputLabels(next, "other-1", "InputPort-0")).toEqual(["y"]);
  });
});

describe("a blank name shows its place", () => {
  it("in values, lines and changes", () => {
    expect(formatLabeledValue([[1, 0]], ["", "green"])).toBe("{0:1, green:0}");
    expect(labeledValueLines([[1, 0]], ["red", ""])).toEqual(["red: 1", "1: 0"]);
    expect(formatDelta([[0, 0]], [[1, 0]], ["", "g"])).toBe("[0] +1");
  });
});
