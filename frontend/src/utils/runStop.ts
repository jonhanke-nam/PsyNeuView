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

/** What a stopped run's answer says, or null when the answer isn't one (#681). */
export function stoppedRun(detail: unknown): { message: string; partial: PartialTrial[] } | null {
  if (!detail || typeof detail !== "object") return null;
  const d = detail as { run_stopped?: string; message?: string; partialResults?: PartialTrial[] };
  if (!d.run_stopped) return null;
  return { message: d.message || "The run was stopped.", partial: Array.isArray(d.partialResults) ? d.partialResults : [] };
}
