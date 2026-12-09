import { describe, expect, it } from "vitest";
import { assignedNames, generateDefaultVarName } from "./defaultNaming";

describe("new component names (#181, #698)", () => {
  it("takes the smallest free number", () => {
    expect(generateDefaultVarName("TransferMechanism", [])).toBe("New_TransferMechanism_1");
    expect(generateDefaultVarName("TransferMechanism", ["New_TransferMechanism_1", "New_TransferMechanism_3"])).toBe("New_TransferMechanism_2");
  });

  it("reads the names the code assigns, not comparisons or indented lines", () => {
    const code = [
      "import psyneulink as pnl",
      "New_TransferMechanism_1 = pnl.TransferMechanism(",
      "    name='New_TransferMechanism_1',",
      ")",
      "rate: float = 0.5",
      "if x == 1:",
      "    inner = 2",
      "comp.add_node(New_TransferMechanism_1)",
    ].join("\n");
    expect(assignedNames(code)).toEqual(["New_TransferMechanism_1", "rate"]);
    expect(assignedNames(undefined)).toEqual([]);
  });

  it("a name the code has but the graph doesn't yet is not given again", () => {
    const code = "New_TransferMechanism_1 = pnl.TransferMechanism(name='New_TransferMechanism_1')\n";
    expect(generateDefaultVarName("TransferMechanism", assignedNames(code))).toBe("New_TransferMechanism_2");
  });
});
