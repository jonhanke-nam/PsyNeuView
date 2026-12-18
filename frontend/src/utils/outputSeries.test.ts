/** The outputs chart series (#868). */
import { describe, expect, it } from "vitest";
import { outputSeries, outputSeriesByTimeStep, traceTrial } from "./outputSeries";
import type { StepNodeEntry, StepNodeValues } from "./traceValues";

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

  it("plots every time step, holding an output's value between the steps its node runs", () => {
    const run = {
      outputNames: ["OUT", "Inner: RT"],
      results: [
        { trial: 0, output: [[0.1, 0.9], [3]] },
        { trial: 1, output: [[0.2, 0.8], [4]] },
      ],
    };
    // Two trials of three time steps: OUT runs at the last step of each, RT
    // (inside a nested model) at the middle one.
    const steps: StepNodeValues = new Map<number, Record<string, StepNodeEntry>>([
      [1, { RT: { value: [[3]], trial: 0 } }],
      [2, { OUT: { value: [[0.1, 0.9]], trial: 0 } }],
      [4, { RT: { value: [[4]], trial: 1 } }],
      [5, { OUT: { value: [[0.2, 0.8]], trial: 1 } }],
    ]);
    const series = outputSeriesByTimeStep(run, 6, steps);
    expect(series.map((s) => s.name)).toEqual(["OUT [0]", "OUT [1]", "Inner: RT"]);
    expect(series[0].x).toEqual([1, 2, 3, 4, 5, 6]);
    expect(series[0].y).toEqual([null, null, 0.1, 0.1, 0.1, 0.2]);
    expect(series[2].y).toEqual([null, 3, 3, 3, 4, 4]);
  });

  it("has nothing to plot by time step when the run recorded no step values", () => {
    const run = { outputNames: ["OUT"], results: [{ trial: 0, output: [[1]] }] };
    expect(outputSeriesByTimeStep(run, 3, new Map())).toEqual([]);
    expect(outputSeriesByTimeStep(run, 3, new Map([[0, { OTHER: { value: [[1]], trial: 0 } }]]))).toEqual([]);
  });
});
