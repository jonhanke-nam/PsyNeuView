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
  const parts = trialPositionParts(trial, trials, stepInTrial, stepsThisTrial);
  return parts && parts.short + parts.suffix;
}

/**
 * The trial text in two parts, so the bar can drop the second when it has no
 * room (#609): `short` is "Trial 1 of 5 · timestep 3 of 4", `suffix` is
 * " in this trial" (empty when there is no timestep within the trial to count).
 */
export function trialPositionParts(
  trial: number | null,
  trials: number,
  stepInTrial: number | null,
  stepsThisTrial: number,
): { short: string; suffix: string } | null {
  if (trials <= 1 || trial === null) return null;
  const head = `Trial ${trial + 1} of ${trials}`;
  if (stepInTrial === null) return { short: head, suffix: "" };
  return { short: `${head} · timestep ${stepInTrial + 1} of ${stepsThisTrial}`, suffix: " in this trial" };
}

/**
 * How much more room than the full words need the bar must have before it
 * goes back from the short trial text to the full one (#609). Without it a
 * width near the edge would flip the words back and forth.
 */
export const TRIAL_WORDS_HYSTERESIS_PX = 24;

/**
 * Whether the bar shows the trial text in full (#609). `available` is the
 * bar's width; `neededFull` is the width one row needs with the full words.
 * Full words stay while they fit; once shortened, they come back only with
 * TRIAL_WORDS_HYSTERESIS_PX to spare.
 */
export function showFullTrialWords(available: number, neededFull: number, showingFull: boolean): boolean {
  return showingFull ? neededFull <= available : neededFull + TRIAL_WORDS_HYSTERESIS_PX <= available;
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
