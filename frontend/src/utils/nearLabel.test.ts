import { describe, expect, it } from "vitest";
import { distanceText, nearestLabel, nearLabelText, nearLabelTitle } from "./resultLabels";
import { nearLabelsOn, sanitizeNearLabels, useNearLabels } from "@/stores/nearLabelStore";

const RED_GREEN = [
  { label: "red", value: [1, 0] },
  { label: "green", value: [0, 1] },
];

describe("nearest output label (#541)", () => {
  it("names the nearest label by Euclidean distance", () => {
    const near = nearestLabel([0.98, 0.02], RED_GREEN)!;
    expect(near.labels).toEqual(["red"]);
    expect(near.distance).toBeCloseTo(Math.hypot(0.02, 0.02), 12);
    expect(near.value).toEqual([1, 0]);
    expect(nearLabelText(near)).toBe("≈ red");
    expect(nearestLabel([[0.38, 0.62]], RED_GREEN)!.labels).toEqual(["green"]);
  });

  it("gives no hint for an exact match: PsyNeuLink's own label shows", () => {
    expect(nearestLabel([1, 0], RED_GREEN)).toBeNull();
    expect(nearestLabel([1 + 1e-9, 0], RED_GREEN)).toBeNull();
  });

  it("gives no hint on a tie between different values", () => {
    expect(nearestLabel([0.5, 0.5], RED_GREEN)).toBeNull();
  });

  it("names every label that stands for the nearest value", () => {
    const near = nearestLabel([0.9, 0.1], [...RED_GREEN, { label: "warm", value: [1, 0] }])!;
    expect(near.labels).toEqual(["red", "warm"]);
    expect(nearLabelText(near)).toBe("≈ red / warm");
    expect(nearLabelTitle(near)).toContain('"warm" stands for the same value');
  });

  it("gives no hint for a value of another length, non-numbers, or no labels", () => {
    expect(nearestLabel([0.9, 0.1, 0], RED_GREEN)).toBeNull();
    expect(nearestLabel(["a", "b"], RED_GREEN)).toBeNull();
    expect(nearestLabel([0.9, 0.1], [])).toBeNull();
    expect(nearestLabel([0.9, 0.1], [{ label: "odd", value: null }])).toBeNull();
    // Only same-length labels compete.
    expect(nearestLabel([0.9, 0.1], [{ label: "long", value: [1, 0, 0] }, ...RED_GREEN])!.labels).toEqual(["red"]);
  });

  it("says how near, how it's measured, and that it isn't PsyNeuLink's", () => {
    const title = nearLabelTitle(nearestLabel([0.97, 0.0], RED_GREEN)!);
    expect(title).toContain("Closest label: red, distance 0.03");
    expect(title).toContain("Euclidean");
    expect(title).toContain("Not PsyNeuLink's label");
    expect(distanceText(0.028284271)).toBe("0.0283");
    expect(distanceText(0)).toBe("0");
  });
});

describe("near-label switch store (#541)", () => {
  it("keeps only nodes switched on, by any of their names", () => {
    expect(sanitizeNearLabels({ a: true, b: false, c: "yes" })).toEqual({ a: true });
    expect(sanitizeNearLabels([1])).toEqual({});
    useNearLabels.getState().hydrate({ output: true });
    const on = useNearLabels.getState().on;
    expect(nearLabelsOn(on, "output-2")).toBe(true);
    expect(nearLabelsOn(on, null, "response")).toBe(false);
    useNearLabels.getState().set("output", false);
    expect(useNearLabels.getState().on).toEqual({});
    useNearLabels.getState().set("hidden-1", true);
    expect(useNearLabels.getState().on).toEqual({ hidden: true });
  });
});
