/**
 * What the Run Timestep bar says (#609, option A; before it, #338 and #340).
 *
 * Plain words in place of the old TRACE bar's: "Run Timestep", not TRACE;
 * "Timestep 3 of 20", not "3/ 20" in code type; "Trial 1 of 5 · timestep 3 of
 * 4 in this trial", both counts at once, in place of the run | trial switch;
 * "▶ Play", not Auto-play; "Stop stepping", not a bare ✕ ("Clear trace").
 * "Timestep" is one word everywhere in the interface (owner, 2026-12-19).
 * Pure, so the words are tested without a browser (traceWords.test.ts).
 */

/** The bar's name, at its left end. */
export const BAR_LABEL = "Run Timestep";

/** What a timestep is, for the bar's name's tooltip. */
export const BAR_TOOLTIP =
  "Step through the run one timestep at a time.\n" +
  "A timestep is one pass of the scheduler: the nodes that run together\n" +
  "(PsyNeuLink calls them an execution set). A trial is a few timesteps.";

export const PLAY_TOOLTIP = "Step through the run by itself, at the speed beside it.";
export const SPEED_TOOLTIP = "How fast Play steps: 1× is a timestep every 400 ms. Remembered (also in Settings ▸ Appearance ▸ Run Timestep).";
export const STOP_LABEL = "Stop stepping";
export const STOP_TOOLTIP = "Stop stepping through the run: the step ring, value pill and run counts leave the graph.";

export function playButtonLabel(isPlaying: boolean): string {
  return isPlaying ? "⏸ Pause" : "▶ Play";
}

/** "Timestep 3 of 20", counted from 1; "Timestep — of 20" before a step is chosen. */
export function timestepCounter(step: number | null, total: number): string {
  return `Timestep ${step !== null ? step + 1 : "—"} of ${total}`;
}

/**
 * Where the current timestep is among the trials: "Trial 1 of 5 · timestep 3
 * of 4 in this trial". Null when the run has no trial boundaries to count by.
 */
export function trialPosition(
  trial: number | null,
  trials: number,
  stepInTrial: number | null,
  stepsThisTrial: number,
): string | null {
  if (trials <= 1 || trial === null) return null;
  const within = stepInTrial !== null ? `timestep ${stepInTrial + 1} of ${stepsThisTrial} in this trial` : null;
  return `Trial ${trial + 1} of ${trials}` + (within ? ` · ${within}` : "");
}

/** The trial a timestep is in: the last boundary at or before it (boundaries rise). */
export function trialOf(step: number | null, boundaries: number[]): number | null {
  if (step === null || boundaries.length === 0) return null;
  let t = 0;
  for (let i = 0; i < boundaries.length; i++) {
    if (boundaries[i] <= step) t = i;
    else break;
  }
  return t;
}
