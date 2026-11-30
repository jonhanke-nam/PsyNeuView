import { describe, expect, it } from "vitest";
import { logSeries, trialRow } from "./logSeries";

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

  it("trialRow", () => {
    expect(trialRow(null)).toBeNull();
    expect(trialRow(7)).toEqual([7]);
    expect(trialRow([[1, 2]])).toEqual([1, 2]);
    expect(trialRow([1, 2])).toEqual([1, 2]);
  });
});
