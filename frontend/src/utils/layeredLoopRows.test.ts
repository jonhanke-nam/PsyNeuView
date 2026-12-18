import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import { applyDagreLayout } from "./layout";
import { ioRowViolations } from "./ioRows";

// Cohen & Huston's Stroop horse race (#860): three inputs, and a loop of four
// nodes that PsyNeuLink marks as outputs.
const LOOP = ["CYCLE", "OUTPUT", "TERMINAL"];
const mech = (id: string, roles: string[]): Node => ({
  id,
  type: "mechanismNode",
  position: { x: 0, y: 0 },
  measured: { width: 120, height: 60 },
  data: { label: id, roles },
});
const edge = (source: string, target: string): Edge => ({ id: `${source}->${target}`, source, target });
const NODES = [
  mech("WORDS_INPUT", ["INPUT"]),
  mech("COLORS_INPUT", ["INPUT"]),
  mech("TASK_INPUT", ["INPUT"]),
  mech("WORDS HIDDEN", LOOP),
  mech("COLORS HIDDEN", LOOP),
  mech("TASK", LOOP),
  mech("RESPONSE", LOOP),
];
const EDGES = [
  ["WORDS_INPUT", "WORDS HIDDEN"], ["COLORS_INPUT", "COLORS HIDDEN"], ["TASK_INPUT", "TASK"],
  ["WORDS HIDDEN", "RESPONSE"], ["COLORS HIDDEN", "RESPONSE"], ["RESPONSE", "WORDS HIDDEN"], ["RESPONSE", "COLORS HIDDEN"],
  ["TASK", "WORDS HIDDEN"], ["TASK", "COLORS HIDDEN"], ["WORDS HIDDEN", "TASK"], ["COLORS HIDDEN", "TASK"],
  ["WORDS HIDDEN", "WORDS HIDDEN"], ["RESPONSE", "RESPONSE"],
].map(([s, t]) => edge(s, t));

describe("Layered on a looping model (#860)", () => {
  it("puts the loop on rows by its structure: hidden layers and TASK in the middle, RESPONSE on top", () => {
    const laid = applyDagreLayout(NODES, EDGES, { direction: "BT" });
    const y = (id: string) => laid.find((n) => n.id === id)!.position.y;
    const rows = new Set(laid.map((n) => n.position.y));
    expect(rows.size).toBe(3);
    expect(y("WORDS HIDDEN")).toBe(y("COLORS HIDDEN"));
    expect(y("TASK")).toBe(y("WORDS HIDDEN"));
    // Bottom-to-top: smaller y is higher.
    expect(y("RESPONSE")).toBeLessThan(y("WORDS HIDDEN"));
    expect(y("WORDS HIDDEN")).toBeLessThan(y("WORDS_INPUT"));
    expect(ioRowViolations(laid)).toEqual([]);
  });
});
