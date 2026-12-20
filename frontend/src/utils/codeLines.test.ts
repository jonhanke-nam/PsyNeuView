import { describe, expect, it } from "vitest";
import { findDeclEndLine, stepCodeRanges } from "./codeLines";

const source = [
  "import psyneulink as pnl", // 1
  "color_input = pnl.ProcessingMechanism(name='color_input')", // 2
  "word_input = pnl.ProcessingMechanism(", // 3
  "    name='word_input',", // 4
  ")", // 5
  "output = pnl.TransferMechanism(", // 6
  "    name='Output',", // 7
  "    function=pnl.Logistic(gain=1.0),", // 8
  ")", // 9
  "comp = pnl.Composition(pathways=[color_input, output])", // 10
].join("\n");

const lineMap = { color_input: 2, word_input: 3, output: 6, comp: 10 };
const node = (varName: string, label = varName, memberNames?: string[]) => ({ data: { varName, label, memberNames } });
const nodes = [node("color_input"), node("word_input"), node("output", "Output")];

const trace = [["color_input", "word_input"], ["Output"], []];

describe("findDeclEndLine", () => {
  it("ends at the parenthesis that closes the declaration", () => {
    expect(findDeclEndLine(source, 2)).toBe(2);
    expect(findDeclEndLine(source, 3)).toBe(5);
    expect(findDeclEndLine(source, 6)).toBe(9);
  });
  it("is the one line when there is no parenthesis", () => {
    expect(findDeclEndLine("x = 1\ny = 2", 1)).toBe(1);
  });
});

describe("stepCodeRanges (#612)", () => {
  it("marks nothing when not stepping", () => {
    expect(stepCodeRanges(trace, null, nodes, lineMap, source)).toEqual([]);
  });

  it("marks every firing node's whole declaration, as a selected node's band does", () => {
    expect(stepCodeRanges(trace, 0, nodes, lineMap, source)).toEqual([
      { from: 2, to: 2 },
      { from: 3, to: 5 },
    ]);
  });

  it("finds a node by its label as well as its variable name", () => {
    expect(stepCodeRanges(trace, 1, nodes, lineMap, source)).toEqual([{ from: 6, to: 9 }]);
  });

  it("marks nothing at a step nobody fires, or past the trace", () => {
    expect(stepCodeRanges(trace, 2, nodes, lineMap, source)).toEqual([]);
    expect(stepCodeRanges(trace, 9, nodes, lineMap, source)).toEqual([]);
  });

  it("skips a node with no line in the code", () => {
    expect(stepCodeRanges([["ghost"]], 0, [node("ghost")], lineMap, source)).toEqual([]);
  });

  it("marks a collapsed composition when a node inside it fires", () => {
    const collapsed = [node("comp", "comp", ["color_input", "Output"])];
    expect(stepCodeRanges(trace, 1, collapsed, lineMap, source)).toEqual([{ from: 10, to: 10 }]);
  });
});
