import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RUN_RESULTS_FOLD_KEY,
  RUN_RESULTS_VIEW_KEY,
  loadFoldAfter,
  loadRunResultsView,
  toFoldAfter,
  useRunResultsView,
} from "./runResultsViewStore";
import { useModelStore } from "./modelStore";

describe("Settings ▸ Appearance ▸ Run results (#611)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });
  });

  it("shows cards by default and remembers Grid", () => {
    expect(loadRunResultsView()).toBe("cards");
    useRunResultsView.getState().setView("grid");
    expect(localStorage.getItem(RUN_RESULTS_VIEW_KEY)).toBe("grid");
    expect(loadRunResultsView()).toBe("grid");
    localStorage.setItem(RUN_RESULTS_VIEW_KEY, "nonsense");
    expect(loadRunResultsView()).toBe("cards");
  });

  it("folds after 12 by default; the number is remembered and kept in range", () => {
    expect(loadFoldAfter()).toBe(12);
    useRunResultsView.getState().setFoldAfter(20);
    expect(localStorage.getItem(RUN_RESULTS_FOLD_KEY)).toBe("20");
    expect(loadFoldAfter()).toBe(20);
    expect(toFoldAfter(1)).toBe(4);
    expect(toFoldAfter("500")).toBe(200);
    expect(toFoldAfter("x")).toBeNull();
  });
});

describe("a run shows its finished results first (#611)", () => {
  const trace = [["a"], ["b"], ["a"], ["b"]];
  beforeEach(() => useModelStore.getState().clearTrace());

  it("doesn't start stepping after a run", () => {
    useModelStore.getState().setExecutionTrace(trace, { a: 2, b: 2 }, [0, 2], 2);
    const s = useModelStore.getState();
    expect(s.traceStep).toBeNull();
    expect(s.executionTrace).toEqual([]);
    expect(s.runTrace).toEqual(trace);
    expect(s.executionCounts).toEqual({ a: 2, b: 2 });
    expect(s.executionTrialBoundaries).toEqual([0, 2]);
  });

  it("Step through starts at the first timestep, and the trace bar's trace is there", () => {
    useModelStore.getState().setExecutionTrace(trace, {}, [0, 2], 2);
    useModelStore.getState().startStepping();
    expect(useModelStore.getState().traceStep).toBe(0);
    expect(useModelStore.getState().executionTrace).toEqual(trace);
  });

  it("going to a step from the finished view starts stepping there", () => {
    useModelStore.getState().setExecutionTrace(trace, {}, [0, 2], 2);
    useModelStore.getState().setTraceStep(2);
    expect(useModelStore.getState().traceStep).toBe(2);
    expect(useModelStore.getState().executionTrace).toEqual(trace);
  });

  it("stopping goes back to the finished results, keeping the run", () => {
    useModelStore.getState().setExecutionTrace(trace, { a: 2 }, [0, 2], 2);
    useModelStore.getState().startStepping(1);
    useModelStore.getState().stopStepping();
    const s = useModelStore.getState();
    expect(s.traceStep).toBeNull();
    expect(s.executionTrace).toEqual([]);
    expect(s.runTrace).toEqual(trace);
    expect(s.executionCounts).toEqual({ a: 2 });
  });

  it("clearing the trace clears the run's trace too", () => {
    useModelStore.getState().setExecutionTrace(trace, {}, [0, 2], 2);
    useModelStore.getState().clearTrace();
    expect(useModelStore.getState().runTrace).toEqual([]);
    useModelStore.getState().startStepping();
    expect(useModelStore.getState().traceStep).toBeNull();
  });
});
