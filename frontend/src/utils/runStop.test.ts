import { describe, expect, it } from "vitest";

import { nextTrialTexts, stoppedRun } from "./runStop";

describe("+ Add trial (#681)", () => {
  it("copies the last trial, not zeros", () => {
    const rows = [["[1, 0]"], ["[0, 1]", "[2]"]];
    const next = nextTrialTexts(rows, ["[0, 0]"]);
    expect(next).toEqual(["[0, 1]", "[2]"]);
    next[0] = "[9, 9]";
    expect(rows[1][0]).toBe("[0, 1]"); // a copy, not the same row
  });

  it("falls back to the given trial when there is none", () => {
    expect(nextTrialTexts([], ["[0, 0]"])).toEqual(["[0, 0]"]);
  });
});

describe("a stopped run's answer (#681)", () => {
  it("reads the message and the trials that finished", () => {
    expect(stoppedRun({ run_stopped: "time", message: "Stopped after 5 s", partialResults: [{ trial: 0, output: [[1]] }] }))
      .toEqual({ message: "Stopped after 5 s", partial: [{ trial: 0, output: [[1]] }] });
  });

  it("is null for any other error", () => {
    expect(stoppedRun("Composition 'x' not found")).toBeNull();
    expect(stoppedRun({ message: "boom" })).toBeNull();
  });
});
