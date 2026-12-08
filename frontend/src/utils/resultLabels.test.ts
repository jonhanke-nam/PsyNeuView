import { describe, expect, it } from "vitest";
import {
  hasResultLabels,
  matchingLabels,
  pillLabels,
  stepInputLabels,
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

describe("value pill labels (#588)", () => {
  const group = (labels: [string, number[]][]) => ({
    portIndex: 0,
    portName: null,
    fromShorthand: true,
    labels: labels.map(([label, value]) => ({ label, value })),
  });
  const response = {
    varName: "response",
    outputPorts: [{}],
    inputPorts: [{}],
    labelsDicts: { input: [], output: [group([["red", [1, 0]], ["green", [0, 1]]])] },
  };
  const task = { varName: "task_input", outputPorts: [{}], inputPorts: [{}] };
  const sent = { task_input: ["color naming", "word reading", [0, 1]] };

  it("shows the output label a value matches exactly, as Run State does", () => {
    expect(pillLabels(response, "response", [[1, 0]], sent, 0)).toEqual({ output: ["red"], input: null });
    expect(pillLabels(response, "response", [[0, 1]], sent, 1).output).toEqual(["green"]);
  });
  it("shows no label for a value near one (near matches wait on #541)", () => {
    expect(pillLabels(response, "response", [[0.9, 0.1]], sent, 0).output).toEqual([]);
  });
  it("shows the label an input node's trial was given", () => {
    expect(pillLabels(task, "task_input", [[1, 0]], sent, 0)).toEqual({ output: [], input: "color naming" });
    expect(pillLabels(task, "task_input", [[0, 1]], sent, 1).input).toBe("word reading");
    // A trial given numbers, a step with no trial, or no run inputs: none.
    expect(pillLabels(task, "task_input", [[0, 1]], sent, 2).input).toBeNull();
    expect(pillLabels(task, "task_input", [[1, 0]], sent, null).input).toBeNull();
    expect(pillLabels(task, "task_input", [[1, 0]], undefined, 0).input).toBeNull();
  });
  it("matches each port's value for a node with several output ports", () => {
    const two = {
      varName: "two",
      outputPorts: [{}, {}],
      labelsDicts: {
        input: [],
        output: [group([["red", [1, 0]]]), { ...group([["go", [1]]]), portIndex: 1 }],
      },
    };
    expect(pillLabels(two, "two", [[1, 0], [1]], undefined, 0).output).toEqual(["red", "go"]);
    expect(pillLabels(two, "two", [[0, 1], [1]], undefined, 0).output).toEqual(["go"]);
  });
  it("finds a node's typed inputs by variable name, then by node name", () => {
    expect(stepInputLabels({ varName: "t" }, "task_input", { t: ["go"] }, 0)).toEqual(["go"]);
    expect(stepInputLabels({ varName: "x" }, "task_input", { task_input: ["go"] }, 0)).toEqual(["go"]);
  });
});
