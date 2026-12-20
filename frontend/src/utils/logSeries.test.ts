import { describe, expect, it } from "vitest";
import { logSeries, trialPorts } from "./logSeries";

// #514: a run's log can hold a trial with no value (null). The chart read
// null[0] and the page crashed to "Something went wrong".
describe("logSeries", () => {
  it("reads one-port rows, flat rows and bare numbers", () => {
    expect(logSeries([[[1, 2]], [[3, 4]]])?.series).toEqual([[1, 3], [2, 4]]);
    expect(logSeries([[1, 2], [3, 4]])?.series).toEqual([[1, 3], [2, 4]]);
    expect(logSeries([5, 6])?.series).toEqual([[5, 6]]);
  });

  it("is null for a log whose only trial has no value, as Botvinick's RESPONSE sent", () => {
    expect(logSeries([null])).toBeNull();
    expect(logSeries([])).toBeNull();
    expect(logSeries(undefined)).toBeNull();
  });

  it("leaves a gap, not a 0, for a trial with no value", () => {
    const s = logSeries([null, [[0.5, 0.25]], null, [[1, 0]]]);
    expect(s?.dims).toBe(2);
    expect(s?.series).toEqual([[null, 0.5, null, 1], [null, 0.25, null, 0]]);
    expect(s?.withValues).toBe(2);
  });

  it("takes the element count from the first trial that has a value", () => {
    expect(logSeries([null, [[1, 2, 3]]])?.dims).toBe(3);
  });

  it("trialPorts", () => {
    expect(trialPorts(null)).toBeNull();
    expect(trialPorts(7)).toEqual([[7]]);
    expect(trialPorts([[1, 2]])).toEqual([[1, 2]]);
    expect(trialPorts([1, 2])).toEqual([[1, 2]]);
    expect(trialPorts([[0.5], [12]])).toEqual([[0.5], [12]]);
  });

  // #615: a node with several ports kept only the first; Stroop's DDM logs
  // [[decision_variable], [response_time]] and the response time was lost.
  it("keeps every port of a multi-port value, port by port", () => {
    const s = logSeries([[[0.5], [12]], [[-0.25], [30]]]);
    expect(s?.ports).toBe(2);
    expect(s?.dims).toBe(2);
    expect(s?.series).toEqual([[0.5, -0.25], [12, 30]]);
    expect(s?.places).toEqual([
      { port: 0, element: 0, width: 1 },
      { port: 1, element: 0, width: 1 },
    ]);
  });

  it("keeps ports of different widths", () => {
    const s = logSeries([[[1, 2], [3]]]);
    expect(s?.series).toEqual([[1], [2], [3]]);
    expect(s?.places.map((p) => [p.port, p.element, p.width])).toEqual([[0, 0, 2], [0, 1, 2], [1, 0, 1]]);
  });
});
