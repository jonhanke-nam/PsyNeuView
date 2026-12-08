import { describe, expect, it } from "vitest";
import { isDefaultPortName, namedSinglePort, portPosition } from "./portWording";

describe("plain words for ports (#544)", () => {
  it("names a port by its position", () => {
    expect(portPosition(0)).toBe("first port");
    expect(portPosition(1)).toBe("second port");
    expect(portPosition(10)).toBe("port 11");
  });
  it("tells PsyNeuLink's made-up port names from the model's own", () => {
    expect(isDefaultPortName("InputPort-0")).toBe(true);
    expect(isDefaultPortName("OutputPort-3")).toBe(true);
    expect(isDefaultPortName("COLOR")).toBe(false);
    expect(isDefaultPortName("")).toBe(true);
  });
  it("gives the name of a node's one named input port, and nothing otherwise", () => {
    expect(namedSinglePort([{ name: "COLOR" }], "color_input")).toBe("COLOR");
    expect(namedSinglePort([{ name: "InputPort-0" }], "color_input")).toBeNull();
    expect(namedSinglePort([{ name: "x" }], "x")).toBeNull();
    expect(namedSinglePort([{ name: "A" }, { name: "B" }], "n")).toBeNull();
    expect(namedSinglePort([], "n")).toBeNull();
    expect(namedSinglePort(undefined)).toBeNull();
  });
});
