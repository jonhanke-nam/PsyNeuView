/**
 * The canvas follows the shared Learning and Controller choices (#527).
 *
 * The parts each choice covers, as show_graph draws them: a learning
 * pathway's TARGET, comparator and learning mechanism with learning; the
 * composition's controller and its objective mechanism with the controller.
 * Shaped like the TD Learning reference model and the Stroop-with-control
 * demo as the backend serializes them.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useModelStore } from "@/stores/modelStore";
import {
  controllerPartNames,
  hiddenPartsMessage,
  hiddenPartsOf,
  learningPartNames,
  NOTHING_HIDDEN,
} from "./viewParts";

const LM = "Learning Mechanism for MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]";
const MP = "MappingProjection from SAMPLE[RESULT] to Action Selection[InputPort-0]";

const mech = (name: string, roles: string[]) => ({ name, varName: name, kind: "mechanism", type: "TransferMechanism", roles });
const proj = (name: string, s: string, r: string, type = "MappingProjection") => ({
  name, type, sender: { mechanism: s, port: null }, receiver: { mechanism: r, port: null },
});

const TD = {
  kind: "composition",
  varName: "TD",
  name: "TD",
  nodes: [
    mech("SAMPLE", ["INPUT", "ORIGIN"]),
    mech("Action Selection", ["OUTPUT"]),
    mech("TARGET for Action Selection", ["INPUT", "LEARNING", "ORIGIN", "TARGET_INPUT"]),
    mech("PredictionError", ["INTERNAL", "LEARNING", "LEARNING_OBJECTIVE"]),
    mech(LM, ["INTERNAL", "LEARNING", "TERMINAL"]),
  ],
  projections: [
    proj(MP, "SAMPLE", "Action Selection"),
    proj("t", "TARGET for Action Selection", "PredictionError"),
    proj("a", "Action Selection", "PredictionError"),
    proj("e", "PredictionError", LM),
    proj("s", "SAMPLE", LM),
  ],
  learning: {
    mechanisms: [
      mech("TARGET for Action Selection", ["INPUT", "LEARNING", "ORIGIN", "TARGET_INPUT"]),
      mech("PredictionError", ["INTERNAL", "LEARNING", "LEARNING_OBJECTIVE"]),
      mech(LM, ["INTERNAL", "LEARNING", "TERMINAL"]),
    ],
    projections: [proj("Learning Projection", LM, MP, "LearningProjection")],
  },
};

const STROOP_CONTROL = {
  kind: "composition",
  varName: "Stroop",
  name: "Stroop",
  nodes: [
    mech("COLOR INPUT", ["INPUT", "ORIGIN"]),
    mech("OUTPUT", ["OUTPUT"]),
    mech("Conflict Monitor", ["CONTROLLER_OBJECTIVE", "CONTROL_OBJECTIVE", "INTERNAL"]),
  ],
  projections: [proj("c", "COLOR INPUT", "OUTPUT"), proj("monitor", "OUTPUT", "Conflict Monitor")],
  controller: {
    mechanism: mech("CONTROL", []),
    objectiveMechanism: mech("Conflict Monitor", ["CONTROLLER_OBJECTIVE"]),
    controlProjections: [{ ...proj("cp", "CONTROL", "OUTPUT", "ControlProjection") }],
    monitorProjections: [proj("monitor", "OUTPUT", "Conflict Monitor")],
  },
};

// Gilzenrat's LC: a control mechanism that is an ordinary node, not the controller.
const GILZENRAT = {
  kind: "composition",
  varName: "G",
  name: "G",
  nodes: [mech("DECISION", ["INTERNAL"]), mech("LC", ["CONTROL"]), mech("LC ObjectiveMechanism", ["CONTROL_OBJECTIVE"])],
  projections: [],
};

describe("the parts each choice covers (#527)", () => {
  it("learning: the TARGET, the comparator and the learning mechanism", () => {
    expect([...learningPartNames(TD)].sort()).toEqual([LM, "PredictionError", "TARGET for Action Selection"].sort());
    expect(learningPartNames(STROOP_CONTROL).size).toBe(0);
  });

  it("learning: none for an AutodiffComposition, whose target and loss show_graph always draws", () => {
    const ego = {
      isAutodiff: true,
      nodes: [mech("STATE", ["INPUT"]), mech("LOSS for PREDICTION", ["LEARNING_OBJECTIVE", "TERMINAL"])],
      learning: { mechanisms: [mech("LOSS for PREDICTION", []), mech("STATE", [])] },
    };
    expect(learningPartNames(ego).size).toBe(0);
  });

  it("controller: the controller and its objective mechanism, not an ordinary control mechanism", () => {
    expect([...controllerPartNames(STROOP_CONTROL)].sort()).toEqual(["CONTROL", "Conflict Monitor"]);
    expect(controllerPartNames(GILZENRAT).size).toBe(0);
  });

  it("hides only what a choice turns off", () => {
    const on = hiddenPartsOf(TD, { showLearning: true, showController: true });
    expect(on.learning.size + on.controller.size).toBe(0);
    const off = hiddenPartsOf(TD, { showLearning: false, showController: true });
    expect(off.learning.size).toBe(3);
  });

  it("says what is hidden in one line, or nothing", () => {
    expect(hiddenPartsMessage(NOTHING_HIDDEN)).toBeNull();
    expect(hiddenPartsMessage({ learning: 3, controller: 0 })).toBe("Hidden on the graph, as in show_graph: learning parts (3 nodes).");
    expect(hiddenPartsMessage({ learning: 0, controller: 1 })).toBe("Hidden on the graph, as in show_graph: the controller (1 node).");
  });
});

function build(comp: unknown) {
  const s = useModelStore.getState();
  s.setFilePath(`/m/${(comp as { name: string }).name}.py`);
  s.setSource("# model");
  s.loadModelFromServer({ compositions: [comp], lineMap: {} });
  const { nodes, edges, hiddenViewParts } = useModelStore.getState();
  return { ids: nodes.map((n) => n.id), edges: edges.map((e) => [e.source, e.target]), hidden: hiddenViewParts };
}

describe("the canvas follows the choices (#527)", () => {
  beforeEach(() => {
    useModelStore.setState({ filePath: "", nodes: [], edges: [], modelError: null, source: "", savedSource: "" });
    useGraphSettings.setState({ showLearning: true, showController: true });
  });

  it("starts as show_graph starts: learning hidden, the controller shown", () => {
    expect(useGraphSettings.getInitialState().showLearning).toBe(false);
    expect(useGraphSettings.getInitialState().showController).toBe(true);
  });

  it("learning off: show_graph's nodes only, no line to a hidden part, and it says so", () => {
    useGraphSettings.setState({ showLearning: false });
    const g = build(TD);
    expect(g.ids.sort()).toEqual(["Action Selection", "SAMPLE"]);
    expect(g.edges).toEqual([["SAMPLE", "Action Selection"]]);
    expect(g.hidden).toEqual({ learning: 3, controller: 0 });
  });

  it("learning on: each learning part once, and nothing hidden", () => {
    const g = build(TD);
    for (const name of ["TARGET for Action Selection", "PredictionError", LM]) {
      expect(g.ids.filter((id) => id === name), name).toHaveLength(1);
    }
    expect(g.hidden).toEqual(NOTHING_HIDDEN);
  });

  it("controller off: no controller, no objective mechanism, no monitor line", () => {
    useGraphSettings.setState({ showController: false });
    const g = build(STROOP_CONTROL);
    expect(g.ids.sort()).toEqual(["COLOR INPUT", "OUTPUT"]);
    expect(g.edges).toEqual([["COLOR INPUT", "OUTPUT"]]);
    expect(g.hidden).toEqual({ learning: 0, controller: 2 });
  });

  it("controller on: the controller and its objective mechanism, each once, and the monitor line once", () => {
    const g = build(STROOP_CONTROL);
    expect(g.ids.filter((id) => id === "Conflict Monitor")).toHaveLength(1);
    expect(g.ids).toContain("CONTROL");
    expect(g.edges.filter(([s, t]) => s === "OUTPUT" && t === "Conflict Monitor")).toHaveLength(1);
    expect(g.hidden).toEqual(NOTHING_HIDDEN);
  });
});
