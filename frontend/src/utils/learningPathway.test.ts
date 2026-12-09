/**
 * "Add learning to this pathway…" (#657): which learning types fit, and the
 * pathway order read from the graph's arrows.
 */
import type { Edge } from "@xyflow/react";
import { describe, expect, it } from "vitest";

import { defaultPathway, learningOptions, learningTouching, orderAlongEdges, type PathwayNode } from "./learningPathway";

const edge = (source: string, target: string, type = "MappingProjection"): Edge =>
  ({ id: `${source}-${target}`, source, target, type: "projectionEdge", data: { type } }) as Edge;
const node = (id: string, type = "TransferMechanism"): PathwayNode => ({ id, varName: id, label: id, type });
const valid = (nodes: PathwayNode[], comp = "Composition") =>
  learningOptions(nodes, comp).filter((o) => o.valid).map((o) => o.id);

describe("learningOptions", () => {
  it("offers backpropagation for three nodes, and TD and reinforcement only for two", () => {
    expect(valid([node("a"), node("b"), node("c")])).toEqual(["backpropagation"]);
    expect(valid([node("a"), node("b")])).toEqual(["backpropagation", "reinforcement", "td"]);
  });

  it("offers Hebbian for one recurrent mechanism and Kohonen for one KohonenMechanism", () => {
    expect(valid([node("r", "RecurrentTransferMechanism")])).toEqual(["hebbian"]);
    expect(valid([node("k", "KohonenMechanism")])).toEqual(["kohonen"]);
    expect(valid([node("t")])).toEqual([]);
  });

  it("offers nothing in an AutodiffComposition, and says learning is built in", () => {
    const opts = learningOptions([node("a"), node("b")], "AutodiffComposition");
    expect(opts.every((o) => !o.valid && /built in/.test(o.reason ?? ""))).toBe(true);
  });
});

describe("orderAlongEdges", () => {
  const edges = [edge("in", "hid"), edge("hid", "out"), edge("ctl", "out", "ControlProjection")];

  it("puts a selection in pathway order whatever order it was picked in", () => {
    expect(orderAlongEdges(["out", "in", "hid"], edges)).toEqual(["in", "hid", "out"]);
  });

  it("refuses a selection that isn't one chain", () => {
    expect(orderAlongEdges(["in", "out"], edges)).toBeNull(); // a gap
    expect(orderAlongEdges(["in", "hid", "x"], [...edges, edge("in", "x")])).toBeNull(); // a branch
  });

  it("ignores arrows that aren't MappingProjections", () => {
    expect(orderAlongEdges(["ctl", "out"], edges)).toBeNull();
  });
});

describe("defaultPathway", () => {
  it("is the longest chain through the composition's mechanisms", () => {
    const edges = [edge("a", "b"), edge("b", "c"), edge("a", "c"), edge("d", "c")];
    expect(defaultPathway(["d", "a", "b", "c"], edges)).toEqual(["a", "b", "c"]);
  });

  it("is empty when nothing is connected", () => {
    expect(defaultPathway(["a", "b"], [])).toEqual([]);
  });
});

describe("learningTouching", () => {
  it("finds the calls and enabled nodes the selection is part of", () => {
    const calls = [
      { composition: "c", method: "add_td_learning_pathway", kind: "td", names: ["cue", "w", "value"], line: 9, endLine: 9, learningRate: null },
    ];
    const enabled = [{ varName: "r", type: "RecurrentTransferMechanism", line: 3 }];
    expect(learningTouching(["value"], calls, enabled).calls).toHaveLength(1);
    expect(learningTouching(["r"], calls, enabled)).toEqual({ calls: [], nodes: ["r"] });
    expect(learningTouching(["other"], calls, enabled)).toEqual({ calls: [], nodes: [] });
  });
});
