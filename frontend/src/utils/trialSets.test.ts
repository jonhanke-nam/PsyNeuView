import { describe, expect, it } from "vitest";
import type { InputSet } from "@/types/model";
import { freeName, inputsKey, setNameProblem, setsForNode } from "./trialSets";

// Trial sets written into the code (#673): the checks the menu makes while a
// name is typed, and what the Inspector lists for a node.

describe("a set's name", () => {
  it("is a Python name the code doesn't already use", () => {
    expect(setNameProblem("congruent", ["comp", "a"])).toBeNull();
    expect(setNameProblem("", [])).toMatch(/Give the set a name/);
    expect(setNameProblem("2nd", [])).toMatch(/don't start with a digit/);
    expect(setNameProblem("my set", [])).toMatch(/letters, digits and _/);
    expect(setNameProblem("class", [])).toMatch(/Python word/);
    expect(setNameProblem("_hidden", [])).toMatch(/hidden/);
    expect(setNameProblem("comp", ["comp"])).toMatch(/already uses/);
  });

  it("is offered free: base, then base_2, base_3", () => {
    expect(freeName("trials", [])).toBe("trials");
    expect(freeName("trials", ["trials", "trials_2"])).toBe("trials_3");
  });
});

const SETS: InputSet[] = [
  { name: "pulse", kind: "run", composition: "comp", inputs: { a: [[1], [0]], b: [[1, 0], [0, 1]] } },
  { name: "xor_gate", kind: "learn", composition: "comp", inputs: { a: [[0], [1], [1]] }, targets: { out: [[0], [1], [0]] } },
];

describe("the sets that give a node values", () => {
  it("are listed with their trials, and as targets for a Learn set's outputs", () => {
    expect(setsForNode(SETS, "a").map((f) => [f.set.name, f.trials, f.as])).toEqual([
      ["pulse", 2, "input"],
      ["xor_gate", 3, "input"],
    ]);
    expect(setsForNode(SETS, "out").map((f) => [f.set.name, f.as])).toEqual([["xor_gate", "target"]]);
    expect(setsForNode(SETS, "c")).toEqual([]);
  });

  it("match a node name carrying PsyNeuLink's session suffix", () => {
    expect(setsForNode(SETS, "b-1").map((f) => f.set.name)).toEqual(["pulse"]);
  });
});

describe("what makes run results current", () => {
  it("is the set chosen and the trials sent, together", () => {
    const a = inputsKey("pulse", { a: [[1]] });
    expect(inputsKey("pulse", { a: [[1]] })).toBe(a);
    expect(inputsKey("other", { a: [[1]] })).not.toBe(a);
    expect(inputsKey("pulse", { a: [[0]] })).not.toBe(a);
  });
});
