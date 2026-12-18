import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { Graphviz } from "@hpcc-js/wasm-graphviz";
import { loopLevels, nodesInLoops, releaseLoopOutputs, runsBack } from "./loopRows";

// show_graph's description of Cohen & Huston's Stroop horse race, as PsyNeuLink gives it.
const HORSE_RACE = readFileSync(path.join(__dirname, "__fixtures__", "loopRows", "horse_race.dot"), "utf8");

const e = (source: string, target: string) => ({ source, target });
// The horse race's arrows, without the self-loops.
const RACE_EDGES = [
  e("WI", "WH"), e("CI", "CH"), e("TI", "T"),
  e("WH", "R"), e("CH", "R"), e("R", "WH"), e("R", "CH"),
  e("T", "WH"), e("T", "CH"), e("WH", "T"), e("CH", "T"),
];
const RACE_NODES = ["WI", "CI", "TI", "WH", "CH", "T", "R"];

describe("loopLevels", () => {
  it("finds the nodes in a loop, not those feeding it, nor a self-loop alone", () => {
    expect([...nodesInLoops(RACE_NODES, RACE_EDGES)].sort()).toEqual(["CH", "R", "T", "WH"]);
    expect(nodesInLoops(["a", "b"], [e("a", "a"), e("a", "b")]).size).toBe(0);
  });

  it("places each loop node by the fewest arrows from an input (the horse race)", () => {
    const levels = loopLevels(RACE_NODES, ["WI", "CI", "TI"], RACE_EDGES);
    expect(Object.fromEntries(levels)).toEqual({ WH: 1, CH: 1, T: 1, R: 2 });
    // Arrows down the loop, and across its middle row, don't rank it.
    expect(runsBack(levels, e("R", "WH"))).toBe(true);
    expect(runsBack(levels, e("T", "WH"))).toBe(true);
    expect(runsBack(levels, e("WH", "R"))).toBe(false);
    expect(runsBack(levels, e("WI", "WH"))).toBe(false);
  });

  it("gives nothing for a model without a loop", () => {
    expect(loopLevels(["a", "b"], ["a"], [e("a", "b")]).size).toBe(0);
  });
});

describe("releaseLoopOutputs", () => {
  it("leaves a description without a loop unchanged", () => {
    const dot = 'digraph g {\n\ta -> b\n\t{\n\t\trank=source\n\t\ta\n\t}\n\t{\n\t\trank=sink\n\t\tb\n\t}\n}';
    expect(releaseLoopOutputs(dot)).toBe(dot);
  });

  it("leaves a loop node that is an input too where it is (a two-node attractor)", () => {
    const dot =
      'digraph g {\n\ta -> b\n\tb -> a\n\t{\n\t\trank=source\n\t\ta\n\t}\n\t{\n\t\trank=sink\n\t\ta\n\t\tb\n\t}\n}';
    expect(releaseLoopOutputs(dot)).toBe(dot);
  });

  it("keeps only the loop's furthest node on the top row", () => {
    const out = releaseLoopOutputs(HORSE_RACE);
    const sink = /\{\s*rank=sink([^}]*)\}/.exec(out)![1].trim().split(/\s+/);
    expect(sink).toEqual(["RESPONSE"]);
    const same = /\{\s*rank=same([^}]*)\}/.exec(out)![1].trim().split(/\n\s*/).sort();
    expect(same).toEqual(['"COLORS HIDDEN"', '"TASK"', '"WORDS HIDDEN"']);
    expect(out).toContain('RESPONSE -> "COLORS HIDDEN" [label="" arrowhead=normal color=black penwidth=1 constraint=false]');
    expect(out).toContain('"COLORS HIDDEN" -> RESPONSE [label="" arrowhead=normal color=black penwidth=1]');
  });

  it("lays the horse race out on three rows, each hidden layer above its input", async () => {
    const gv = await Graphviz.load();
    const json = JSON.parse(gv.layout(releaseLoopOutputs(HORSE_RACE), "json", "dot"));
    const at = new Map<string, [number, number]>(
      json.objects.filter((o: { pos?: string }) => o.pos).map((o: { name: string; pos: string }) => [o.name, o.pos.split(",").map(Number)]),
    );
    const y = (n: string) => at.get(n)![1];
    const x = (n: string) => at.get(n)![0];
    // Graphviz's y points up: inputs lowest, RESPONSE highest.
    expect(new Set(["WORDS_INPUT", "COLORS_INPUT", "TASK_INPUT"].map(y)).size).toBe(1);
    expect(new Set(["WORDS HIDDEN", "COLORS HIDDEN", "TASK"].map(y)).size).toBe(1);
    expect(y("WORDS HIDDEN")).toBeGreaterThan(y("WORDS_INPUT"));
    expect(y("RESPONSE")).toBeGreaterThan(y("WORDS HIDDEN"));
    // Left to right as the inputs go.
    expect(x("WORDS HIDDEN")).toBeLessThan(x("COLORS HIDDEN"));
    expect(x("COLORS HIDDEN")).toBeLessThan(x("TASK"));
  });
});
