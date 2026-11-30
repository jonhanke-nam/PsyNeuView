/**
 * With learning shown, a projection that learns is show_graph's diamond
 * between its sender and receiver, and stands for the projection (#469).
 */
import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import {
  LEARNED_PROJECTION_NODE,
  learnedProjectionsFor,
  placeLearnedProjections,
  splitLearnedProjections,
  toReceiverId,
} from "./learnedProjections";
import { positionsOnScreen } from "./positionsOnScreen";

const node = (id: string, x: number, y: number): Node => ({ id, type: "mechanismNode", position: { x, y }, data: { label: id } });

function xor(): { nodes: Node[]; edges: Edge[] } {
  return {
    nodes: [node("Input", 0, 400), node("Hidden", 0, 200), node("Output", 0, 0), node("Learning Mechanism for Input Weights", 300, 300)],
    edges: [
      { id: "Input Weights", source: "Input", target: "Hidden", type: "projectionEdge", targetHandle: "InputPort-0", data: { label: "input_weights", varName: "input_weights" } },
      { id: "Output Weights", source: "Hidden", target: "Output", type: "projectionEdge", data: { label: "output_weights" } },
    ],
  };
}

describe("which projections are drawn as diamonds", () => {
  it("takes show_graph's own, where its picture with learning shown came with the model", () => {
    const { edges } = xor();
    const look = { projections: [{ name: "Input Weights", shape: "diamond", color: "black", sender: "Input", receiver: "Hidden" }] };
    expect(learnedProjectionsFor(look, [], edges).map((p) => p.name)).toEqual(["Input Weights"]);
  });

  it("otherwise, each projection a learning projection ends on", () => {
    const { edges } = xor();
    const learning = [
      { receiver: { mechanism: "Output Weights" } },
      { receiver: { mechanism: "Comparator" } }, // a node, not a projection
    ];
    expect(learnedProjectionsFor(undefined, learning, edges).map((p) => p.name)).toEqual(["Output Weights"]);
  });
});

describe("a projection that learns, drawn as its diamond", () => {
  it("splits the line at the diamond: sender to diamond keeps the projection's id, diamond to receiver is new", () => {
    const { nodes, edges } = xor();
    const made = splitLearnedProjections(nodes, edges, [{ name: "Input Weights", color: "black" }]);
    expect(made.get("Input Weights")).toBe("Input Weights");
    const diamond = nodes.find((n) => n.type === LEARNED_PROJECTION_NODE)!;
    expect(diamond.id).toBe("Input Weights");
    expect(diamond.data).toMatchObject({ label: "Input Weights", projectionId: "Input Weights", showGraphShape: "diamond", stroke: "var(--pnv-projection-mapping)" });
    expect(diamond.draggable).toBe(false);
    // Between its ends until a layout places it.
    expect(diamond.position).toEqual({ x: 0, y: 300 });

    const into = edges.find((e) => e.id === "Input Weights")!;
    const out = edges.find((e) => e.id === toReceiverId("Input Weights"))!;
    expect([into.source, into.target]).toEqual(["Input", "Input Weights"]);
    expect([out.source, out.target]).toEqual(["Input Weights", "Hidden"]);
    // The receiver's port stays on the half that reaches it.
    expect(out.targetHandle).toBe("InputPort-0");
    expect(into.targetHandle).toBeUndefined();
    // Both halves stand for the projection, with its data.
    for (const e of [into, out]) expect(e.data).toMatchObject({ projectionId: "Input Weights", varName: "input_weights" });
    // The other projection doesn't learn here: one line.
    expect(edges.find((e) => e.id === "Output Weights")!.target).toBe("Output");
  });

  it("names the diamond apart from a node with the projection's name", () => {
    const { nodes, edges } = xor();
    nodes.push(node("Output Weights", 500, 500));
    splitLearnedProjections(nodes, edges, [{ name: "Output Weights" }]);
    expect(nodes.filter((n) => n.type === LEARNED_PROJECTION_NODE).map((n) => n.id)).toEqual(["Output Weights (projection)"]);
  });

  it("skips a projection the canvas doesn't draw", () => {
    const { nodes, edges } = xor();
    expect(splitLearnedProjections(nodes, edges, [{ name: "nowhere" }]).size).toBe(0);
    expect(edges).toHaveLength(2);
  });

  it("goes midway between its ends in a custom layout, and is never saved in one", () => {
    const { nodes, edges } = xor();
    splitLearnedProjections(nodes, edges, [{ name: "Input Weights" }]);
    nodes[0].position = { x: 0, y: 600 }; // Input, moved and saved
    const size = (n: Node) => (n.type === LEARNED_PROJECTION_NODE ? { w: 100, h: 40 } : { w: 60, h: 40 });
    placeLearnedProjections(nodes, edges, size);
    const diamond = nodes.find((n) => n.type === LEARNED_PROJECTION_NODE)!;
    // Centres: Input (30, 620), Hidden (30, 220): midway (30, 420).
    expect(diamond.position).toEqual({ x: 30 - 50, y: 420 - 20 });
    expect(Object.keys(positionsOnScreen(nodes))).not.toContain("Input Weights");
    expect(Object.keys(positionsOnScreen(nodes))).toContain("Input");
  });
});

describe("a diamond placed between its ends", () => {
  it("moves aside, across the line, off a node that sits midway", () => {
    const { nodes, edges } = xor();
    splitLearnedProjections(nodes, edges, [{ name: "Input Weights" }]);
    // A node right where the diamond would go.
    nodes.push(node("PredictionError", 0, 280));
    const size = (n: Node) => (n.type === LEARNED_PROJECTION_NODE ? { w: 100, h: 40 } : { w: 60, h: 40 });
    placeLearnedProjections(nodes, edges, size);
    const d = nodes.find((n) => n.type === LEARNED_PROJECTION_NODE)!;
    // Still level with the midpoint (the ends are one above the other), but clear of the node.
    expect(d.position.y).toBe(300 + 20 - 20);
    const pe = { x0: 0, x1: 60 };
    expect(d.position.x + 100 <= pe.x0 || d.position.x >= pe.x1).toBe(true);
  });
});
