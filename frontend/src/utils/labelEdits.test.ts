import { describe, expect, it } from "vitest";
import {
  applyLabelEdit,
  currentGroups,
  labelEditDescription,
  labelNameProblem,
  labelValueText,
  notEditableReason,
  parseLabelValue,
} from "./labelEdits";
import type { LabelsDicts } from "@/types/model";

const DICTS: LabelsDicts = {
  input: [
    { portIndex: 0, portName: "RED_task", fromShorthand: false, labels: [{ label: "name_colour", value: [1, 0] }] },
    { portIndex: 1, portName: "WORD_task", fromShorthand: false, labels: [{ label: "on", value: [1] }, { label: "off", value: [0] }] },
  ],
  output: [],
};

describe("label edits (#459, step 4)", () => {
  it("reads the current set per port", () => {
    expect(currentGroups(DICTS, "input")).toEqual([
      { portIndex: 0, labels: [{ label: "name_colour", value: [1, 0] }] },
      { portIndex: 1, labels: [{ label: "on", value: [1] }, { label: "off", value: [0] }] },
    ]);
    expect(currentGroups(DICTS, "output")).toEqual([]);
    expect(currentGroups(undefined, "input")).toEqual([]);
  });

  it("adds, renames, changes and removes one label", () => {
    const groups = currentGroups(DICTS, "input");
    const added = applyLabelEdit(groups, 0, null, { label: "name_word", value: [0, 1] });
    expect(added[0].labels.map((l) => l.label)).toEqual(["name_colour", "name_word"]);
    const renamed = applyLabelEdit(groups, 1, "on", { label: "yes", value: [1] });
    expect(renamed[1].labels).toEqual([{ label: "yes", value: [1] }, { label: "off", value: [0] }]);
    const removed = applyLabelEdit(groups, 0, "name_colour", null);
    expect(removed.map((g) => g.portIndex)).toEqual([1]);
    // A first label on a port without any.
    expect(applyLabelEdit([], 2, null, { label: "a", value: [1] })).toEqual([{ portIndex: 2, labels: [{ label: "a", value: [1] }] }]);
    // The original is left alone.
    expect(groups[0].labels).toHaveLength(1);
  });

  it("checks a name", () => {
    expect(labelNameProblem("", [])).toMatch(/needs a name/);
    expect(labelNameProblem(" red", [])).toMatch(/space/);
    expect(labelNameProblem("red", ["red"])).toMatch(/already has a label called "red"/);
    expect(labelNameProblem("red", ["green"])).toBeNull();
  });

  it("reads a value and checks it against the port's shape", () => {
    expect(parseLabelValue("[1, 0, 0]", [3])).toEqual({ value: [1, 0, 0] });
    expect(parseLabelValue("1, 0, 0", [3])).toEqual({ value: [1, 0, 0] });
    expect(parseLabelValue("[[1, 0, 0]]", [3])).toEqual({ value: [[1, 0, 0]] });
    expect(parseLabelValue("[0.5]", [1])).toEqual({ value: [0.5] });
    expect(parseLabelValue("[1, 0]", [3])).toEqual({ error: "This port takes 3 numbers; this has 2." });
    expect(parseLabelValue("[1]", [1, 2])).toEqual({ error: "This port takes 2 numbers; this has 1." });
    expect(parseLabelValue("red", [3])).toHaveProperty("error");
    expect(parseLabelValue("[]", [3])).toHaveProperty("error");
    expect(parseLabelValue("", [3])).toEqual({ error: "A label needs a value." });
    // No shape known: any numbers.
    expect(parseLabelValue("[1, 2]", undefined)).toEqual({ value: [1, 2] });
  });

  it("refuses to edit what it can't write back", () => {
    expect(notEditableReason(DICTS.input)).toBeNull();
    expect(notEditableReason([{ portIndex: null, portName: null, portKey: "NOPE", fromShorthand: false, labels: [] }])).toMatch(/names no port/);
    expect(notEditableReason([{ portIndex: 0, portName: "A", fromShorthand: true, labels: [{ label: "x", value: null, valueText: "<obj>" }] }])).toMatch(/plain numbers/);
  });

  it("describes each edit for Undo", () => {
    expect(labelEditDescription("input", null, { label: "cyan", value: [0] }, "c")).toBe("Added input label cyan on c");
    expect(labelEditDescription("input", "red", null, "c")).toBe("Removed input label red on c");
    expect(labelEditDescription("output", "red", { label: "rouge", value: [0] }, "c")).toBe("Renamed output label red → rouge on c");
    expect(labelEditDescription("output", "red", { label: "red", value: [0] }, "c")).toBe("Changed output label red on c");
    expect(labelValueText([[1, 0], [0.5]])).toBe("[[1, 0], [0.5]]");
  });
});
