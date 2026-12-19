import { describe, expect, it } from "vitest";
import { MARK_ROWS, legendRoles } from "./LegendMarks";

// #609 decision 4, B6: the Legend explains the role colours, the run badges,
// the step ring and the value pill on every model, Stroop included.
describe("the Legend's colours and marks", () => {
  const node = (roles: string[]) => ({ type: "mechanismNode", data: { roles } });

  it("lists the role colours a plain model is drawn in, inputs and outputs first", () => {
    // Stroop: three inputs, two hidden layers, an output and a decision.
    const roles = legendRoles([
      node(["INTERNAL"]),
      node(["INPUT"]),
      node(["INPUT"]),
      node(["OUTPUT"]),
      node([]),
    ]);
    expect(roles.map((r) => r.name)).toEqual(["input", "output", "internal"]);
    expect(roles[0].color).toBe("var(--pnv-role-input)");
    expect(roles[1].color).toBe("var(--pnv-role-output)");
  });

  it("uses the user's own role colours when set", () => {
    const roles = legendRoles([node(["INPUT"])], { INPUT: "#123456" });
    expect(roles[0].color).toBe("#123456");
  });

  it("leaves out nodes that aren't mechanisms (frames, ports)", () => {
    expect(legendRoles([{ type: "compositionNode", data: { roles: ["INPUT"] } }])).toEqual([]);
  });

  it("explains the badge, the step ring and the pill in plain words", () => {
    expect(MARK_ROWS.badge.label).toBe("runs so far, of all its runs");
    expect(MARK_ROWS.ring.label).toBe("running at this timestep");
    expect(MARK_ROWS.pill.label).toBe("its value at this timestep");
    for (const row of Object.values(MARK_ROWS)) expect(row.tip).not.toMatch(/EXECUTION_SET|NODE_EXECUTION|time step/);
  });
});
