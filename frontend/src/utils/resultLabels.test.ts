import { describe, expect, it } from "vitest";
import {
  hasResultLabels,
  matchingLabels,
  typedInputLabels,
  nodeTrialLabels,
  outputLabelText,
  outputLabelTitle,
  resultVectorLabels,
  resultsCsv,
  type LabelledResults,
} from "./resultLabels";

const RESULTS: LabelledResults = {
  outputNames: ["task_demand", "colour_name"],
  results: [
    { trial: 0, output: [[1, 0], [1, 0, 0]], labels: [[], ["red", "warm"]] },
    { trial: 1, output: [[1, 0], [0, 1, 0]], labels: [[], ["green"]] },
    { trial: 2, output: [[1, 0], [0.5, 0, 0]], labels: [[], []] },
  ],
  nodeOutputLabels: { "colour_name-1": [[["red", "warm"]], [["green"]], [[]]] },
};

describe("result labels (#459)", () => {
  it("shows one label, or every label that stands for the value", () => {
    expect(outputLabelText(["red"])).toBe("red");
    expect(outputLabelText(["red", "warm"])).toBe("red / warm");
    expect(outputLabelText([])).toBeNull();
    expect(outputLabelText(undefined)).toBeNull();
    expect(outputLabelTitle(["red", "warm"])).toContain('"warm" stands for the same value');
  });

  it("reads a result vector's labels and copes with older runs", () => {
    expect(resultVectorLabels(RESULTS.results[0], 1)).toEqual(["red", "warm"]);
    expect(resultVectorLabels(RESULTS.results[0], 0)).toEqual([]);
    expect(resultVectorLabels({ trial: 0, output: [1] }, 0)).toEqual([]);
    expect(hasResultLabels(RESULTS)).toBe(true);
    expect(hasResultLabels({ results: [{ trial: 0, output: [1] }] })).toBe(false);
  });

  it("finds a node's labels with or without PsyNeuLink's -N suffix", () => {
    expect(nodeTrialLabels(RESULTS, "colour_name", 1)).toEqual([["green"]]);
    expect(nodeTrialLabels(RESULTS, "colour_name-1", 0)).toEqual([["red", "warm"]]);
    expect(nodeTrialLabels(RESULTS, "response", 0)).toBeNull();
    expect(nodeTrialLabels({ results: [] }, "colour_name", 0)).toBeNull();
  });

  it("exports CSV with a label column, empty when nothing matches", () => {
    expect(resultsCsv(RESULTS).split("\n")).toEqual([
      "trial,output,label,value_0,value_1,value_2",
      "1,task_demand,,1,0",
      "1,colour_name,red / warm,1,0,0",
      "2,task_demand,,1,0",
      "2,colour_name,green,0,1,0",
      "3,task_demand,,1,0",
      "3,colour_name,,0.5,0,0",
      "",
    ]);
  });

  it("quotes a label with a comma", () => {
    const csv = resultsCsv({ results: [{ trial: 0, output: [[1]], labels: [["a, b"]] }] });
    expect(csv).toContain('"a, b"');
    expect(csv).toContain("output[0]");
  });
});

describe("matchingLabels (#540)", () => {
  const labels = [
    { label: "red", value: [1, 0] },
    { label: "warm", value: [1, 0] },
    { label: "green", value: [0, 1] },
    { label: "odd", value: null },
  ];
  it("finds every label whose value equals this one, to within rounding", () => {
    expect(matchingLabels([[1, 0]], labels)).toEqual(["red", "warm"]);
    expect(matchingLabels([0, 1 + 1e-9], labels)).toEqual(["green"]);
  });
  it("finds none for a value between labels, a wrong length, or no numbers", () => {
    expect(matchingLabels([0.5, 0.5], labels)).toEqual([]);
    expect(matchingLabels([1, 0, 0], labels)).toEqual([]);
    expect(matchingLabels("red", labels)).toEqual([]);
    expect(matchingLabels([1, 0], [])).toEqual([]);
  });
});

describe("typedInputLabels (#540)", () => {
  it("reads a one-port node's typed label for a trial", () => {
    expect(typedInputLabels(["red", [0, 1]], 0, 1)).toEqual(["red"]);
    expect(typedInputLabels(["red", [0, 1]], 1, 1)).toBeNull();
  });
  it("reads each port's label for a node with several", () => {
    expect(typedInputLabels([[[1, 0], "go"]], 0, 2)).toEqual([null, "go"]);
  });
  it("is null when the run sent nothing for the trial", () => {
    expect(typedInputLabels(undefined, 0, 1)).toBeNull();
    expect(typedInputLabels(["red"], 3, 1)).toBeNull();
  });
});
