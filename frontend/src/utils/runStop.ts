/**
 * Stop a model run in flight (#681), and the trial "+ Add trial" appends.
 *
 * Stop (Stop run in the Execution tab, ⌘., or Stop on "Still running") asks the
 * backend to end the run's worker process; a fresh one serves the next
 * request. The run's own request then answers 409 (stopped) with the trials
 * that finished, which the Run tab shows.
 */

import { useStatusStore } from "@/stores/statusStore";

/** After this long, a run that is still going says so and offers Stop (#681). */
export const STILL_RUNNING_AFTER_S = 10;
export const STILL_RUNNING_MESSAGE = "Still running the model…";

/** Ask the backend to stop the run. Resolves to whether there was one. */
export async function stopRun(): Promise<boolean> {
  useStatusStore.getState().setStopping();
  try {
    const resp = await fetch("/api/model/stop-run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (!resp.ok) return false;
    return !!(await resp.json()).stopped;
  } catch {
    return false;
  }
}

/**
 * The trial "+ Add trial" appends (#681): a copy of the last trial, so a new
 * trial starts from inputs the model already ran with. An all-zero trial (the
 * old default) can leave a decision with no drift, which never ends. With no
 * trials yet, the fallback (zeros).
 */
export function nextTrialTexts(rows: string[][], fallback: string[]): string[] {
  const last = rows[rows.length - 1];
  return last ? last.slice() : fallback.slice();
}

/** A trial that finished before a run was stopped (#681). */
export interface PartialTrial {
  trial: number;
  output: unknown;
}

/** A stopped run's unfinished trials (#882): whether they can be run on
 *  their own, from trial `from` (1-based), and if not, why. */
export interface RestOfRun {
  from: number;
  total: number;
  safe: boolean;
  why: string | null;
}

export interface StoppedRun {
  message: string;
  partial: PartialTrial[];
  /** "stopped" (Stop), "time" (its time limit), "passes" (#799). */
  reason: string;
  total: number;
  /** The time limit it stopped at, in seconds. */
  timeLimit: number | null;
  rest: RestOfRun | null;
}

/** What a stopped run's answer says, or null when the answer isn't one (#681). */
export function stoppedRun(detail: unknown): StoppedRun | null {
  if (!detail || typeof detail !== "object") return null;
  const d = detail as {
    run_stopped?: string;
    message?: string;
    partialResults?: PartialTrial[];
    total?: number;
    time_limit?: number | null;
    rest?: RestOfRun | null;
  };
  if (!d.run_stopped) return null;
  return {
    message: d.message || "The run was stopped.",
    partial: Array.isArray(d.partialResults) ? d.partialResults : [],
    reason: d.run_stopped,
    total: typeof d.total === "number" ? d.total : 0,
    timeLimit: typeof d.time_limit === "number" ? d.time_limit : null,
    rest: d.rest && typeof d.rest.from === "number" ? d.rest : null,
  };
}

/** A trial set from trial `from` (1-based) on: the rest of a stopped run (#882). */
export function restOfInputs<T>(inputs: Record<string, T[]>, from: number): Record<string, T[]> {
  return Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.slice(from - 1)]));
}
