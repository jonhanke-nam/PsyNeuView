/** The outputs chart series (#868). */
import { describe, expect, it } from "vitest";
import { outputSeries, traceTrial } from "./outputSeries";

describe("OutputChart (#868)", () => {
  it("draws one line per element of each output, over the trials", () => {
    const series = outputSeries({
      outputNames: ["OUT-1", "RT"],
      results: [
        { trial: 0, output: [[0.1, 0.9], [3]] },
        { trial: 1, output: [[0.2, 0.8], [4]] },
      ],
    });
    expect(series.map((s) => s.name)).toEqual(["OUT [0]", "OUT [1]", "RT"]);
    expect(series[0]).toEqual({ name: "OUT [0]", x: [1, 2], y: [0.1, 0.2] });
    expect(series[2].y).toEqual([3, 4]);
  });

  it("follows the trace bar to its trial", () => {
    expect(traceTrial(null, [0, 3])).toBeNull();
    expect(traceTrial(4, [0, 3, 6])).toBe(1);
    expect(traceTrial(0, [0, 3, 6])).toBe(0);
  });
});
