import { describe, expect, it } from "vitest";
import {
  DEFAULT_FOLD_AFTER,
  colourKeyRoles,
  foldButtonText,
  foldParts,
  gridCellText,
  gridColumns,
  outputVectorNames,
  partsText,
  ranBeforeLearning,
  resultRole,
  runTimeText,
  runTimeTip,
  shownColumns,
  stepChipText,
  valueParts,
} from "./runResultsView";

describe("values as 'port value' (#611)", () => {
  it("names each element, with no braces", () => {
    const parts = valueParts([[1, 0]], ["red_word", "green_word"]);
    expect(parts).toEqual([
      { name: "red_word", value: "1" },
      { name: "green_word", value: "0" },
    ]);
    expect(partsText(parts!)).toBe("red_word 1 · green_word 0");
  });

  it("rounds as the rest of the tab rounds", () => {
    expect(partsText(valueParts([0.90021234, 0.0998], ["a", "b"])!)).toBe("a 0.9002 · b 0.0998");
  });

  it("writes an unnamed vector as its numbers", () => {
    expect(partsText(valueParts([1, 0, 0])!)).toBe("1 0 0");
    expect(partsText(valueParts(0.5)!)).toBe("0.5");
  });

  it("ignores names that don't fit, and a blank name shows its place", () => {
    expect(valueParts([1, 2], ["only"])!.every((p) => p.name === null)).toBe(true);
    expect(valueParts([1, 2], ["a", ""])![1].name).toBe("1");
  });

  it("leaves a matrix to be written whole", () => {
    expect(valueParts([[1, 2], [3, 4]])).toBeNull();
    expect(valueParts("text")).toBeNull();
  });
});

describe("folding long vectors (#611)", () => {
  const parts = Array.from({ length: 25 }, (_, i) => i);

  it("folds after 12 by default and says how many there are", () => {
    expect(DEFAULT_FOLD_AFTER).toBe(12);
    const { shown, hidden } = foldParts(parts, DEFAULT_FOLD_AFTER, false);
    expect(shown).toHaveLength(12);
    expect(hidden).toBe(13);
    expect(foldButtonText(25, false)).toBe("show all 25");
    expect(foldButtonText(25, true)).toBe("show fewer");
  });

  it("shows everything once opened, and doesn't fold for one value over", () => {
    expect(foldParts(parts, 12, true).hidden).toBe(0);
    expect(foldParts(parts.slice(0, 13), 12, false).hidden).toBe(0);
    expect(foldParts(parts.slice(0, 14), 12, false).hidden).toBe(2);
  });

  it("folds a grid cell the same way", () => {
    expect(gridCellText(Array.from({ length: 25 }, () => 0), 12)).toBe(`${Array(12).fill("0").join(" ")} … (+13)`);
    expect(gridCellText([100], 12)).toBe("100");
    expect(gridCellText(undefined, 12)).toBe("—");
  });
});

describe("roles and the color key (#611)", () => {
  it("calls a node that is neither input nor output internal, PsyNeuLink's word", () => {
    expect(resultRole([])).toBe("internal");
    expect(resultRole(undefined)).toBe("internal");
    expect(resultRole(["INTERNAL"])).toBe("internal");
    expect(resultRole(["INPUT"])).toBe("input");
    expect(resultRole(["OUTPUT"])).toBe("output");
    expect(resultRole(["INPUT", "OUTPUT"])).toBe("input and output");
  });

  it("lists the key's roles once each, in a fixed order", () => {
    expect(colourKeyRoles(["internal", "output", "input", "output", "controller"])).toEqual(["input", "output", "internal", "controller"]);
    expect(colourKeyRoles([])).toEqual([]);
  });
});

describe("the results grid (#611 B)", () => {
  const cols = gridColumns(
    [{ name: "color_input", roles: ["INPUT"], ports: ["InputPort-0"] }],
    [
      { name: "color_hidden", roles: ["INTERNAL"], ports: ["RESULT"] },
      { name: "decision", roles: ["OUTPUT"], ports: ["DECISION_VARIABLE", "RESPONSE_TIME"] },
    ],
  );

  it("has the inputs given, then the nodes after the trial, with their ports", () => {
    expect(cols.map((c) => c.key)).toEqual(["in:color_input", "out:color_hidden", "out:decision"]);
    expect(cols[2].ports).toEqual(["DECISION_VARIABLE", "RESPONSE_TIME"]);
    expect(cols.map((c) => c.role)).toEqual(["input", "internal", "output"]);
  });

  it("shows inputs and outputs by default; internal nodes when added", () => {
    expect(shownColumns(cols, new Set()).map((c) => c.node)).toEqual(["color_input", "decision"]);
    expect(shownColumns(cols, new Set(["out:color_hidden"])).map((c) => c.node)).toEqual(["color_input", "color_hidden", "decision"]);
    expect(shownColumns(cols, new Set(), new Set(["in:color_input"])).map((c) => c.node)).toEqual(["decision"]);
  });

  it("gives a node with no ports one column", () => {
    expect(gridColumns([], [{ name: "x" }])[0].ports).toEqual([""]);
  });
});

describe("names and words (#611)", () => {
  it("B1: names the ports of a node with several output vectors", () => {
    expect(outputVectorNames(["decision", "decision"], 2, ["DECISION_VARIABLE", "RESPONSE_TIME"])).toEqual([
      "decision · DECISION_VARIABLE",
      "decision · RESPONSE_TIME",
    ]);
    // An older saved run: the node's ports, in order.
    expect(outputVectorNames(["decision", "decision"], 2, null, () => ["A", "B"])).toEqual(["decision · A", "decision · B"]);
    // A node named once keeps its name alone.
    expect(outputVectorNames(["response"], 1, ["RESULT"])).toEqual(["response"]);
    expect(outputVectorNames(undefined, 1)).toEqual(["output[0]"]);
  });

  it("B6: one wording for a run's time", () => {
    expect(runTimeText(600, 100)).toBe("ran in 0.6 s (0.1 s in PsyNeuLink)");
    expect(runTimeText(600)).toBe("ran in 0.6 s");
    expect(runTimeTip(600, 100)).toContain("PsyNeuLink took 0.1 s");
  });

  it("the step chip says which timestep of the trial", () => {
    expect(stepChipText(2, 4)).toBe("Timestep 3 of 4 in this trial");
  });

  it("tags a run made before the latest learning", () => {
    expect(ranBeforeLearning("code", { version: "abc", learned: true })).toBe(true);
    expect(ranBeforeLearning(null, { version: "abc", learned: true })).toBe(true);
    expect(ranBeforeLearning("abc", { version: "abc", learned: true })).toBe(false);
    expect(ranBeforeLearning("code", { version: "code", learned: false })).toBe(false);
  });
});
