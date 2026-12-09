import { describe, expect, it } from "vitest";
import {
  controlInfoOf,
  controllerChange,
  draftFrom,
  draftProblems,
  objectiveBlock,
  parseValues,
  signalCount,
  suggestedValues,
  type ControllerDraft,
} from "./controllerSpec";

// #658: the controller dialog's draft, and the change it sends.

const comp = {
  kind: "composition",
  name: "comp",
  varName: "comp",
  nodes: [
    { kind: "mechanism", name: "STIM", varName: "stim", outputPorts: [{ name: "RESULT", shape: [1] }], parameterPorts: [{ name: "slope" }], params: {}, function: { params: { slope: 1 } } },
    {
      kind: "mechanism", name: "DECISION", varName: "decision",
      outputPorts: [{ name: "DECISION_VARIABLE", shape: [1] }, { name: "RESPONSE_TIME", shape: [1] }, { name: "PROBABILITY_UPPER_THRESHOLD", shape: [1] }],
      parameterPorts: [{ name: "threshold" }, { name: "drift_rate" }],
      params: {}, function: { params: { threshold: [1.0] } },
    },
    { kind: "mechanism", name: "OUT", varName: "out", outputPorts: [{ name: "RESULT", shape: [2] }], parameterPorts: [], params: {}, function: null },
    { kind: "composition", name: "inner", varName: "inner", nodes: [] },
  ],
  controller: {
    mechanism: { name: "ctl", varName: "ctl" },
    settings: {
      type: "OptimizationControlMechanism",
      monitored: [{ node: "DECISION", nodeVar: "decision", port: "PROBABILITY_UPPER_THRESHOLD" }],
      controlSignals: [{ node: "DECISION", nodeVar: "decision", parameter: "threshold", range: { start: 0.5, stop: 2, step: 0.5 } }],
      objective: "default",
      direction: "minimize",
    },
  },
};

describe("controller dialog draft (#658)", () => {
  it("reads a composition's own mechanisms and its controller", () => {
    const info = controlInfoOf(comp);
    expect(info.nodes.map((n) => n.varName)).toEqual(["stim", "decision", "out"]);
    expect(info.nodes[1].numbers.threshold).toBe(1);
    expect(info.controller).toMatchObject({ name: "ctl", varName: "ctl" });
  });

  it("opens Edit controller… on what the model has", () => {
    const d = draftFrom(controlInfoOf(comp));
    expect(d.monitor).toEqual([{ node: "decision", port: "PROBABILITY_UPPER_THRESHOLD" }]);
    expect(d.signals[0]).toMatchObject({ node: "decision", parameter: "threshold", mode: "range", start: "0.5", stop: "2", step: "0.5" });
    expect(d.direction).toBe("minimize");
    expect(d.objective).toBe("default");
  });

  it("sends PsyNeuLink's pieces as the set_controller change", () => {
    const d: ControllerDraft = {
      monitor: [{ node: "decision", port: "PROBABILITY_UPPER_THRESHOLD" }],
      signals: [{ node: "decision", parameter: "threshold", mode: "values", values: "0.5, 1, 2", start: "", stop: "", step: "" }],
      objective: "default",
      direction: "maximize",
    };
    expect(controllerChange("comp", d)).toEqual({
      action: "set_controller",
      composition: "comp",
      monitor: [{ node: "decision", port: "PROBABILITY_UPPER_THRESHOLD" }],
      control_signals: [{ node: "decision", parameter: "threshold", values: [0.5, 1, 2] }],
      objective: "default",
      direction: "maximize",
      search: "grid",
    });
  });

  it("says what is wrong, in plain words", () => {
    const nodes = controlInfoOf(comp).nodes;
    expect(draftProblems({ monitor: [], signals: [], objective: "sum", direction: "maximize" }, nodes)).toEqual([
      "Choose at least one output to monitor",
      "Choose at least one parameter to control",
    ]);
    expect(objectiveBlock("default", [{ node: "out", port: "RESULT" }], nodes)).toMatch(/single number/);
    expect(objectiveBlock("ratio", [{ node: "decision", port: "RESPONSE_TIME" }], nodes)).toMatch(/choose two/);
    expect(objectiveBlock("sum", [{ node: "out", port: "RESULT" }], nodes)).toBeNull();
  });

  it("counts values and ranges, and suggests values around the current one", () => {
    const base = { node: "d", parameter: "threshold", start: "0.5", stop: "2", step: "0.5", values: "" };
    expect(signalCount({ ...base, mode: "range" })).toBe(4);
    expect(signalCount({ ...base, mode: "range", step: "0" })).toMatch(/more than 0/);
    expect(signalCount({ ...base, mode: "values", values: "1, x" })).toMatch(/numbers/);
    expect(parseValues("0.5 1,2")).toEqual([0.5, 1, 2]);
    expect(suggestedValues(1)).toBe("0.5, 1, 2");
    expect(suggestedValues(undefined)).toBe("0.5, 1, 2");
    expect(suggestedValues(4)).toBe("2, 4, 8");
  });
});
