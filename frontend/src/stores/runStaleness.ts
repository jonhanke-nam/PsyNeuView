/**
 * Keeps `useRunResults().stale` true while anything the results were computed
 * from has changed (#337, #674): the model's code, the chosen composition, the
 * inputs or trial set, the run settings, or the weights in use (a Learn or a
 * Reset since, #724).
 *
 * The check itself is `changedInputs` in `computedFrom.ts`, the one currency
 * check every derived view uses: the run records the versions of its inputs
 * when it starts; this compares them with the versions now.
 *
 * Performance: typing must not pay for this. The run's hash is computed once,
 * when it starts; the current source is hashed only after edits pause
 * (`CHECK_DELAY_MS`), only while there are results to check, and each source
 * string is hashed at most once (`cachedSourceHash`).
 *
 * Out-of-date results are kept and dimmed, never hidden: the trace bar, Run
 * State and the value pills and run badges on the graph stay, dimmed, with a
 * note (#674). Undo back to the exact state that ran makes the versions match,
 * and everything current again. Layout and fold or expand changes leave the
 * source text alone, so they never make results stale.
 *
 * Switching to another composition in the same file makes them stale too: they
 * describe the composition that ran, not the one now chosen. Switching back
 * makes them current again.
 *
 * So does choosing another trial set, or changing a trial, after a run (#673):
 * the results are from the trials that ran, not the ones the Run tab shows.
 * Putting the same trials back makes them current again.
 */
import { useModelStore } from "./modelStore";
import { useRunResults, type RunResults } from "./runResultsStore";
import { changedInputs, useInputVersions, type ComputedFrom, type InputKey } from "./computedFrom";
import { cachedSourceHash, sourceForHash } from "@/utils/sourceHash";

export const CHECK_DELAY_MS = 150;

/** How results from an earlier version of the model look: dimmed. */
export const STALE_STYLE = { opacity: 0.45 } as const;

/** Did the composition that ran differ from `composition`, the one now chosen? */
export function isOtherComposition(composition: string | null | undefined): boolean {
  const ran = useRunResults.getState().results?.chosenComposition;
  return !!ran && !!composition && ran !== composition;
}

/** What a run was computed from; older results carry only the code and composition. */
export function runComputedFrom(results: RunResults | null | undefined): ComputedFrom | null {
  if (!results) return null;
  return {
    code: results.sourceHash ?? null,
    composition: results.chosenComposition ?? null,
    ...results.computedFrom,
  };
}

/** The versions of everything a run depends on, now. */
export function currentRunInputs(source: string, composition?: string | null): ComputedFrom {
  const { versions } = useInputVersions.getState();
  return {
    code: cachedSourceHash(source),
    composition: composition ?? null,
    inputs: versions.inputs ?? null,
    runSettings: versions.runSettings ?? null,
    weights: versions.weights ?? null,
  };
}

/** Which of the run's inputs differ from `source`, `composition` and the published versions. */
export function runChangedInputs(source: string, composition?: string | null): InputKey[] {
  const from = runComputedFrom(useRunResults.getState().results);
  if (!from?.code) return [];
  return changedInputs(from, currentRunInputs(source, composition));
}

/**
 * Do the current results describe something other than `source` (a different
 * version of the model), `composition` (a different composition in it), or
 * the inputs and run settings now in the Run panel?
 */
export function isStale(source: string, composition?: string | null): boolean {
  return runChangedInputs(source, composition).length > 0;
}

function check(): void {
  const { source, activeComposition } = useModelStore.getState();
  const because = runChangedInputs(source, activeComposition);
  const stale = because.length > 0;
  const runs = useRunResults.getState();
  if (stale === runs.stale && because.join() === runs.staleBecause.join()) return;
  runs.setStale(stale, because);
}

let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(): void {
  if (timer !== null) clearTimeout(timer);
  // Nothing to compare against: don't hash at all.
  if (!useRunResults.getState().results?.sourceHash) {
    timer = null;
    return;
  }
  timer = setTimeout(() => {
    timer = null;
    check();
  }, CHECK_DELAY_MS);
}

let installed = false;

/** Start watching. Idempotent; the Run panel calls it when it mounts. */
export function watchRunStaleness(): void {
  if (installed) return;
  installed = true;
  useModelStore.subscribe((s, prev) => {
    if (s.source !== prev.source || s.activeComposition !== prev.activeComposition) schedule();
  });
  // #674: the inputs and run settings the Run panel publishes.
  useInputVersions.subscribe((s, prev) => {
    if (s.versions !== prev.versions) schedule();
  });
}

/** Re-check soon, e.g. right after new results land. */
export function recheckRunStaleness(): void {
  schedule();
}

/**
 * For the e2e suite only (a browser under automation, as `__pnvUndoTest`):
 * the two sides of the staleness check, so a test that finds results stale
 * can attach what differs (#366).
 */
if (typeof window !== "undefined" && typeof navigator !== "undefined" && navigator.webdriver) {
  (window as unknown as { __pnvStalenessTest?: unknown }).__pnvStalenessTest = {
    state: () => {
      const results = useRunResults.getState().results;
      const { source, activeComposition } = useModelStore.getState();
      const ranHash = results?.sourceHash ?? null;
      return {
        ranHash,
        ranSource: ranHash ? sourceForHash(ranHash) ?? null : null,
        ranComposition: results?.chosenComposition ?? null,
        source,
        sourceHash: cachedSourceHash(source),
        activeComposition: activeComposition ?? null,
        stale: useRunResults.getState().stale,
        staleBecause: useRunResults.getState().staleBecause,
        ranFrom: runComputedFrom(results),
        now: currentRunInputs(source, activeComposition),
      };
    },
  };
}
