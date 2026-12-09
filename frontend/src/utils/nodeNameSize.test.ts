import { describe, expect, it } from "vitest";
import { namesInCode, nodeNameProblem, sizeProblem, sizeText } from "./nodeNameSize";

const CODE = `import psyneulink as pnl
import numpy as np
input_node = pnl.TransferMechanism(name='input_node')
New_TransferMechanism_1 = pnl.TransferMechanism(name='New_TransferMechanism_1')
comp = pnl.Composition(name='comp')
`;

const placed = { varName: "New_TransferMechanism_1", currentName: "New_TransferMechanism_1", renameVariable: true, source: CODE, otherNames: ["input_node", "comp"] };

describe("a node's new name, checked as it is typed (#699)", () => {
  it("reads the names the code assigns and imports", () => {
    expect([...namesInCode(CODE)].sort()).toEqual(["New_TransferMechanism_1", "comp", "input_node", "np", "pnl"]);
  });

  it("accepts a new Python name", () => {
    expect(nodeNameProblem("colors_input", placed)).toBeNull();
    expect(nodeNameProblem("New_TransferMechanism_1", placed)).toBeNull();
  });

  it("refuses what would break the code, saying why", () => {
    expect(nodeNameProblem("", placed)).toMatch(/needs a name/);
    expect(nodeNameProblem("colors input", placed)).toMatch(/letters, digits and _/);
    expect(nodeNameProblem("3x", placed)).toMatch(/letters, digits and _/);
    expect(nodeNameProblem("class", placed)).toMatch(/keyword/);
    expect(nodeNameProblem("np", placed)).toMatch(/already used/);
    expect(nodeNameProblem("input_node", placed)).toMatch(/already used/);
  });

  it("a node whose name isn't its variable may take a name with spaces", () => {
    const shown = { ...placed, varName: "color", currentName: "COLOR INPUT", renameVariable: false };
    expect(nodeNameProblem("HUE INPUT", shown)).toBeNull();
    expect(nodeNameProblem("comp", shown)).toMatch(/already exists/);
  });
});

describe("a mechanism's size (#699)", () => {
  it("is shown as a number, or one per input", () => {
    expect(sizeText([{ shape: [3] }])).toBe("3");
    expect(sizeText([{ shape: [3] }, { shape: [2] }])).toBe("[3, 2]");
  });

  it("takes whole numbers above 0", () => {
    for (const ok of ["3", "[3]", "3, 2", "[3, 2]", "(4,)"]) expect(sizeProblem(ok), ok).toBeNull();
    for (const bad of ["", "0", "-1", "three", "1.5", "[]"]) expect(sizeProblem(bad), bad).not.toBeNull();
  });
});
