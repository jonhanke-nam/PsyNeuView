import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { useModelStore } from "./modelStore";
import { useRunResults } from "./runResultsStore";
import { CHECK_DELAY_MS, isStale, watchRunStaleness } from "./runStaleness";
import { cachedSourceHash, hashSource } from "@/utils/sourceHash";
import { useInputVersions, versionOf } from "./computedFrom";

const RAN = "gain = 1.0\n";
const EDITED = "gain = 2.0\n";

function runOn(source: string) {
  useRunResults.getState().setResults({
    results: [],
    logs: {},
    numTrials: 0,
    sourceHash: cachedSourceHash(source),
    compositionName: "stroop",
    chosenComposition: "stroop",
    computedFrom: {
      code: cachedSourceHash(source),
      composition: "stroop",
      inputs: useInputVersions.getState().versions.inputs ?? null,
      runSettings: useInputVersions.getState().versions.runSettings ?? null,
    },
  });
}

describe("run results staleness (#337)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    watchRunStaleness();
    useModelStore.getState().setSource(RAN);
    useRunResults.getState().clearResults();
    useModelStore.setState({ activeComposition: "stroop" });
    useInputVersions.setState({ versions: { inputs: versionOf([1, 0]), runSettings: versionOf("Python") } });
  });
  afterEach(() => vi.useRealTimers());

  it("hashes the same text the same, different text differently", () => {
    expect(hashSource(RAN)).toBe(hashSource(String(RAN)));
    expect(hashSource(RAN)).not.toBe(hashSource(EDITED));
  });

  it("no results, never stale", () => {
    expect(isStale(EDITED)).toBe(false);
  });

  it("an edit makes results stale and keeps the trace (dimmed); undo makes them current", () => {
    runOn(RAN);
    useModelStore.setState({ executionTrace: [["a"]] as never });
    useModelStore.getState().setSource(EDITED);
    // Not while typing: only once edits pause.
    expect(useRunResults.getState().stale).toBe(false);
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(true);
    expect(useRunResults.getState().staleBecause).toEqual(["code"]);
    // #674: the trace stays, for the views to dim; it is not cleared.
    expect(useModelStore.getState().executionTrace).toHaveLength(1);

    useModelStore.getState().setSource(RAN);
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(false);
  });

  it("the same text set again (a fold toggle's reload) is not stale", () => {
    runOn(RAN);
    useModelStore.getState().setSource(`${RAN}`.slice(0));
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(false);
  });

  it("new results and clearing both reset staleness", () => {
    runOn(RAN);
    useModelStore.getState().setSource(EDITED);
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(true);
    runOn(EDITED);
    expect(useRunResults.getState().stale).toBe(false);
    useRunResults.getState().clearResults();
    expect(useRunResults.getState().stale).toBe(false);
  });

  it("choosing another composition makes results stale; choosing back makes them current", () => {
    runOn(RAN);
    useModelStore.setState({ activeComposition: "other" });
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(true);
    expect(isStale(RAN, "other")).toBe(true);
    useModelStore.setState({ activeComposition: "stroop" });
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(false);
  });

  // #674: the owner's case. Run, change the inputs: out of date. Change
  // them back (Undo): current again.
  it("changing the inputs makes results stale; changing them back makes them current", () => {
    runOn(RAN);
    useInputVersions.getState().setVersion("inputs", versionOf([0, 1]));
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(true);
    expect(useRunResults.getState().staleBecause).toEqual(["inputs"]);
    useInputVersions.getState().setVersion("inputs", versionOf([1, 0]));
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(false);
  });

  it("changing the run settings makes results stale", () => {
    runOn(RAN);
    useInputVersions.getState().setVersion("runSettings", versionOf("PyTorch"));
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().staleBecause).toEqual(["runSettings"]);
  });

  it("results from before #674 (code and composition only) still work", () => {
    useRunResults.getState().setResults({
      results: [], logs: {}, numTrials: 0,
      sourceHash: cachedSourceHash(RAN), chosenComposition: "stroop",
    });
    useInputVersions.getState().setVersion("inputs", versionOf([0, 1]));
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(false);
    useModelStore.getState().setSource(EDITED);
    vi.advanceTimersByTime(CHECK_DELAY_MS);
    expect(useRunResults.getState().stale).toBe(true);
  });
});
