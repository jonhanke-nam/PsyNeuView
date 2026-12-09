import { describe, expect, it } from "vitest";

import { declaredKind, nextPortName, portKindsFor } from "./addPort";

describe("Add port (#656)", () => {
  it("offers input and output ports on every mechanism, and the signal its class takes", () => {
    expect(portKindsFor("TransferMechanism")).toEqual(["input", "output"]);
    expect(portKindsFor("ControlMechanism")).toEqual(["input", "output", "control"]);
    expect(portKindsFor("OptimizationControlMechanism")).toEqual(["input", "output", "control"]);
    // A GatingMechanism is a kind of ControlMechanism in PsyNeuLink, but takes gating signals.
    expect(portKindsFor("GatingMechanism")).toEqual(["input", "output", "gating"]);
    expect(portKindsFor(undefined)).toEqual(["input", "output"]);
  });

  it("suggests a name that isn't taken", () => {
    expect(nextPortName("input", [])).toBe("new_input_1");
    expect(nextPortName("output", ["new_output_1"])).toBe("new_output_2");
    expect(nextPortName("control", [])).toBe("new_control_1");
  });

  it("says which shown ports the code writes, and under which kind", () => {
    const ports = { a: { input: ["cue"], output: ["copy"] }, ctrl: { control: ["gain"] } };
    expect(declaredKind(ports, "a", "input", "cue")).toBe("input");
    expect(declaredKind(ports, "a", "input", "InputPort-0")).toBeNull();
    expect(declaredKind(ports, "a", "output", "copy")).toBe("output");
    // A control signal is shown among the mechanism's output ports.
    expect(declaredKind(ports, "ctrl", "output", "gain")).toBe("control");
    expect(declaredKind(ports, "nobody", "output", "gain")).toBeNull();
  });
});
