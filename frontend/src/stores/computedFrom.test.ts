import { describe, it, expect } from "vitest";
import { changedInputs, isCurrent, outOfDateText, versionOf } from "./computedFrom";

describe("the one currency check (#674)", () => {
  const ran = { code: "c1", composition: "stroop", inputs: versionOf({ a: [[1, 0]] }), runSettings: "r1" };

  it("nothing changed: current", () => {
    expect(changedInputs(ran, { ...ran })).toEqual([]);
    expect(isCurrent(ran, { ...ran })).toBe(true);
  });

  it("names each input that changed, in a fixed order", () => {
    const now = { ...ran, runSettings: "r2", inputs: versionOf({ a: [[0, 1]] }) };
    expect(changedInputs(ran, now)).toEqual(["inputs", "runSettings"]);
    expect(isCurrent(ran, now)).toBe(false);
  });

  it("an unknown version on either side is never a change", () => {
    expect(changedInputs({ code: "c1" }, { code: "c1", inputs: "x" })).toEqual([]);
    expect(changedInputs({ ...ran, inputs: null }, { ...ran, inputs: "x" })).toEqual([]);
    expect(changedInputs(null, ran)).toEqual([]);
  });

  it("going back to the same values is current again (Undo)", () => {
    const back = { ...ran, inputs: versionOf({ a: [[1, 0]] }) };
    expect(isCurrent(ran, back)).toBe(true);
  });

  it("says what changed, in plain words", () => {
    expect(outOfDateText(["inputs"])).toBe("Out of date: the inputs changed since this run.");
    expect(outOfDateText(["code", "inputs"])).toBe("Out of date: the model changed since this run.");
    expect(outOfDateText(["composition"])).toBe("Out of date: another composition is chosen.");
    expect(outOfDateText([])).toBe("");
  });
});
