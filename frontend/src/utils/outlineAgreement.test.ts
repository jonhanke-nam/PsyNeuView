import { describe, expect, it } from "vitest";
import { hexOf, measureOutlines, outlinesFromGraphviz, type Outline } from "./outlineAgreement";

const showGraph = outlinesFromGraphviz({
  objects: [
    { name: "cluster_EM", color: "red" },
    { name: "QUERY", pos: "1,1", color: "green", penwidth: "3" },
    { name: "SCORES", pos: "1,2", color: "black", penwidth: "1" },
    { name: "RETRIEVED", pos: "1,3", color: "red", penwidth: "3" },
  ],
});
const canvas = (over: Record<string, Outline> = {}) =>
  new Map<string, Outline>(
    Object.entries({
      QUERY: { color: "#00ff00", width: 5 },
      SCORES: { color: "#000000", width: 4 },
      RETRIEVED: { color: "#ff0000", width: 5 },
      "NOT IN THE PICTURE": { color: "#123456", width: 9 },
      ...over,
    }),
  );

describe("outline agreement (#812)", () => {
  it("reads show_graph's colors as Graphviz draws them, and no frames", () => {
    expect([...showGraph.keys()]).toEqual(["QUERY", "SCORES", "RETRIEVED"]);
    expect(showGraph.get("QUERY")).toEqual({ color: "#00ff00", width: 3 });
  });

  it("agrees whatever the line width setting, and skips nodes show_graph doesn't draw", () => {
    expect(measureOutlines(canvas(), showGraph)).toEqual({ agree: 3, nodes: 3, off: [] });
  });

  it("names a node drawn black and thin where show_graph's is green and heavy", () => {
    const { agree, off } = measureOutlines(canvas({ QUERY: { color: "#000000", width: 4 } }), showGraph);
    expect(agree).toBe(2);
    expect(off).toEqual(["QUERY: #000000, show_graph #00ff00; line 4, show_graph heavy"]);
  });

  it("catches every node drawn alike, as the PyTorch view's nested nodes were", () => {
    const plain = { color: "#000000", width: 4 };
    expect(measureOutlines(canvas({ QUERY: plain, RETRIEVED: plain, "NOT IN THE PICTURE": plain }), showGraph).off).toHaveLength(2);
  });

  it("reads computed colors", () => {
    expect(hexOf("rgb(160, 32, 240)")).toBe("#a020f0");
    expect(hexOf("#FFA500")).toBe("#ffa500");
  });
});
