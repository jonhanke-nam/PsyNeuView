import { describe, expect, it } from "vitest";
import { loopLevels, nodesInLoops, runsBack } from "./loopRows";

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
