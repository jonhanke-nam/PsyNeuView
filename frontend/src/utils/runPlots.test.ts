import { describe, expect, it } from "vitest";
import { load } from "js-yaml";
import { withinTrial, type ChartSeries } from "./chartSeries";
import {
  accuracyByEpoch,
  answerRows,
  answerTally,
  chosenSeries,
  defaultChoice,
  defaultView,
  endOfTrial,
  expectedSources,
  gotTarget,
  heatmapTrace,
  labelledOutputs,
  outputsAgainstTargets,
  plotItems,
  plotYaml,
  pnlSnippet,
  trialNames,
} from "./runPlots";

const NODES = [
  { label: "stim", varName: "stim", roles: ["INPUT"] },
  { label: "response", varName: "response_layer", roles: ["OUTPUT"], outputPorts: [{ name: "RESULT" }, { name: "DECISION ENERGY" }] },
  { label: "hidden", varName: "hidden", roles: [] },
];

const RUN = {
  logs: {
    stim: { trials: [0, 1], values: [[[1, 0]], [[0, 1]]] },
    response: {
      trials: [0, 1],
      values: [[[0.2, 0.8]], [[0.7, 0.3]]],
      passes: [0, 0],
      timeSteps: [2, 2],
      items: { "DECISION ENERGY": [[0.4], [null]] },
    },
    hidden: { trials: [0, 0, 1], values: Array.from({ length: 3 }, () => [Array.from({ length: 12 }, (_, i) => i - 3)]) },
  },
};

describe("the node picker (#615 A)", () => {
  const items = plotItems(RUN, NODES, null);

  it("offers every logged node by role, and what the model logs itself", () => {
    expect(items.map((i) => [i.key, i.group, i.own])).toEqual([
      ["stim", "Inputs", false],
      ["response", "Outputs", false],
      ["response › DECISION ENERGY", "Outputs", true],
      ["hidden", "Inside the model", false],
    ]);
    const energy = items[2];
    expect(energy.title).toBe("response: DECISION ENERGY");
    expect(energy.series[0].y).toEqual([0.4, null]);
    expect(energy.series[0].port).toBe("DECISION ENERGY");
    expect(energy.series[0].passes).toEqual([0, 0]);
  });

  it("starts with what the model logs itself", () => {
    expect(defaultChoice(items)).toEqual(["response › DECISION ENERGY"]);
  });

  it("draws more than ten elements as a heatmap, fewer as lines", () => {
    expect(defaultView(items[3])).toBe("heatmap");
    expect(defaultView(items[1])).toBe("lines");
  });

  it("draws at most five chosen elements as lines, coloured in order", () => {
    const hidden = items[3].series;
    expect(chosenSeries(hidden, null).map((s) => s.name)).toEqual(["hidden[0]", "hidden[1]", "hidden[2]", "hidden[3]", "hidden[4]"]);
    const picked = chosenSeries(hidden, [7, 2, 9, 1, 0, 4]);
    expect(picked.map((s) => [s.name, s.colorIndex])).toEqual([
      ["hidden[7]", 0],
      ["hidden[2]", 1],
      ["hidden[9]", 2],
      ["hidden[1]", 3],
      ["hidden[0]", 4],
    ]);
  });
});

describe("the heatmap (#615 B)", () => {
  it("takes each trial's last value, one row per element, centred on 0 when negative", () => {
    const hidden = plotItems(RUN, NODES, null)[3].series;
    expect(endOfTrial(hidden[0])).toEqual({ x: [1, 2], y: [-3, -3] });
    const trace = heatmapTrace(hidden);
    expect(trace.type).toBe("heatmap");
    expect(trace.x).toEqual([1, 2]);
    expect(trace.y).toHaveLength(12);
    expect([trace.zmin, trace.zmax]).toEqual([-8, 8]);
    expect(trace.colorscale).toHaveLength(3);
  });

  it("is sequential from 0 when nothing is negative", () => {
    const trace = heatmapTrace(plotItems(RUN, NODES, null)[0].series);
    expect([trace.zmin, trace.zmax]).toEqual([0, 1]);
    expect(trace.colorscale).toHaveLength(2);
  });
});

describe("within a trial, in PsyNeuLink's words", () => {
  const s: ChartSeries = { name: "a", hover: "a", node: "a", port: "", element: "0", x: [1, 1, 2], y: [0, 1, 2], passes: [0, 1, 0], timeSteps: [0, 0, 0] };
  it("names the Pass and Timestep of a node that ran several times in its trial", () => {
    expect(withinTrial(s, 1)).toBe(", Pass 1, Timestep 0");
    expect(withinTrial(s, 2)).toBe("");
  });
});

describe("exports (#615 A)", () => {
  const energy = plotItems(RUN, NODES, null)[2];

  it("YAML in PsyNeuLink's shape, counted from 0, with the model, version and call", () => {
    const doc = load(
      plotYaml({ chart: energy.title, model: "botvinick.py", psyneulink: "0.20.2.0", call: "comp.run(inputs=…)", series: energy.series }),
    ) as any;
    expect(doc.model).toBe("botvinick.py");
    expect(doc.psyneulink).toBe("0.20.2.0");
    expect(doc.counted_from).toBe(0);
    expect(doc.series[0]).toEqual({
      node: "response",
      port: "DECISION ENERGY",
      element: "0",
      Trial: [0, 1],
      Pass: [0, 0],
      Time_step: [2, 2],
      value: [0.4, null],
    });
  });

  it("a PsyNeuLink snippet that logs the item and reads the log", () => {
    const code = pnlSnippet({ composition: "comp", call: "comp.run(inputs=stimuli)", items: [energy, { node: "my node", item: "value" }] });
    expect(code).toContain('response_layer.log.set_log_conditions("DECISION ENERGY")');
    expect(code).toContain('comp.nodes["my node"].log.set_log_conditions("value")');
    expect(code).toContain("comp.run(inputs=stimuli)");
    expect(code).toContain("response_log = response_layer.log.nparray_dictionary()[comp.default_execution_id]");
  });
});

describe("answers in Learn (#615 C)", () => {
  it("a one-hot target by its largest element; any other within 0.5", () => {
    expect(gotTarget([0.2, 0.7, 0.1], [0, 1, 0])).toBe(true);
    expect(gotTarget([0.6, 0.4, 0.1], [0, 1, 0])).toBe(false);
    expect(gotTarget([0.51], [1])).toBe(true);
    expect(gotTarget([0.5], [1])).toBe(false);
    expect(gotTarget([0.5], [0, 1])).toBeNull();
  });

  const targets = { out: [[0], [1], [1], [0]] };

  it("accuracy by epoch: XOR stuck at 0.5 gets half (the 0s), solved gets all", () => {
    const stuck = [[[0.49]], [[0.49]], [[0.49]], [[0.49]]];
    const solved = [[[0.1]], [[0.9]], [[0.8]], [[0.2]]];
    expect(accuracyByEpoch([{ epoch: 1, outputs: stuck }, { epoch: 2, outputs: solved }, { epoch: 3 }], targets, ["out"])).toEqual([
      { epoch: 1, accuracy: 0.5 },
      { epoch: 2, accuracy: 1 },
      { epoch: 3, accuracy: null },
    ]);
  });

  it("outputs against targets, trial by trial; null when they don't line up", () => {
    const pairs = outputsAgainstTargets([[[0.5]], [[0.5]], [[0.5]], [[0.5]]], targets, ["out"])!;
    expect(pairs).toHaveLength(1);
    expect(pairs[0].output.y).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(pairs[0].target.y).toEqual([0, 1, 1, 0]);
    expect(pairs[0].output.x).toEqual([1, 2, 3, 4]);
    expect(outputsAgainstTargets([[[0.5, 0.1]]], targets, ["out"])).toBeNull();
  });
});

describe("answers in Run (#615 C)", () => {
  const run = {
    results: [
      { trial: 0, output: [[1, 0]], labels: [["red"]] },
      { trial: 1, output: [[0, 1]], labels: [["green"]] },
    ],
    trialInputs: {
      color_input: ["red", "red"],
      word_input: ["red", "green"],
      task_input: ["color naming", "color naming"],
      bias: [[1], [1]],
    },
  };

  it("names each trial by its inputs' labels", () => {
    expect(trialNames(run.trialInputs, 2)).toEqual(["red · red · color naming", "red · green · color naming"]);
  });

  it("offers the inputs that share the output's labels as expected answers", () => {
    expect(labelledOutputs(run)).toEqual([0]);
    expect(expectedSources(run, 0)).toEqual(["color_input", "word_input"]);
  });

  it("checks each answer against the chosen input", () => {
    const rows = answerRows(run, 0, "color_input");
    expect(rows.map((r) => [r.answer, r.expected, r.right])).toEqual([
      ["red", "red", true],
      ["green", "red", false],
    ]);
    expect(answerTally(rows)).toBe("1 of 2 as expected");
    expect(answerTally(answerRows(run, 0, null))).toBeNull();
  });
});
