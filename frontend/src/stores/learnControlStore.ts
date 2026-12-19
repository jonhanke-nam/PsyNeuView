/**
 * What the Execution tab's Learn button needs from the Learning section
 * (#868). The section keeps the training settings, the progress and the
 * results; the button sits in the row of controls at the top of the tab, so
 * the section publishes here whether Learn can start, why not, and how.
 */
import { create } from "zustand";
import type { NeverFinishes } from "@/utils/scheduleChecks";

export interface LearnControl {
  /** The model has a composition that can learn. */
  learnable: boolean;
  /** Why Learn can't start now (its tooltip); null when it can. */
  why: string | null;
  /** Training is being submitted or is running. */
  busy: boolean;
  /** "Learning… epoch 3/20" while busy. */
  progress: string | null;
  start: (() => void) | null;
  /** Stop the training (#882): Stop learning, or ⌘. */
  cancel: (() => void) | null;
  /** Stop has been asked for and the training is ending. */
  stopping?: boolean;
  /** Why training could never finish, with its trial count: the row of
   *  controls shows it in the one warning box, when Run's has none. */
  neverFinishes?: { why: NeverFinishes; trials: number | null } | null;
}

export const NO_LEARN: LearnControl = { learnable: false, why: "This model has no learning", busy: false, progress: null, start: null, cancel: null };

export const useLearnControl = create<{ control: LearnControl; publish: (c: LearnControl) => void }>((set) => ({
  control: NO_LEARN,
  publish: (control) => set({ control }),
}));

/** How to stop, naming Stop's key when there is one ("⌘."). */
function orWith(stopKeys: string): string {
  return stopKeys ? `, or with ${stopKeys}${stopKeys.endsWith(".") ? "" : "."}` : ".";
}

/** Run's tooltip while Learn is training (#880): Run waits for it, and
 *  Learn's own button is now Stop learning (#882). */
export function learningBlocksRun(stopKeys: string): string {
  return `Learning in progress. Run will use the new weights when it finishes. Stop it with Stop learning${orWith(stopKeys)}`;
}

/** Learn's tooltip while a run is going (#880): Run's button is now Stop run (#882). */
export function runBlocksLearn(stopKeys: string): string {
  return `A run is in progress. Stop it with Stop run${orWith(stopKeys)}`;
}

/** Why Learn is grayed out, in the order a learner would fix things; null when it can start. */
export function learnBlocked(p: {
  learnable: boolean;
  composition: string | null;
  /** Learn's tooltip while a run is going (runBlocksLearn), or null. */
  runInProgress?: string | null;
  neverFinishes: string | null;
  cellsValid: boolean;
  rateValid: boolean;
}): string | null {
  if (!p.learnable) return "This model has no learning";
  if (!p.composition) return "Choose a composition to train";
  if (p.runInProgress) return p.runInProgress;
  if (p.neverFinishes) return `${p.neverFinishes}. See why below the buttons`;
  if (!p.cellsValid) return "Fix the highlighted training cells first";
  if (!p.rateValid) return "Fix the learning rate first";
  return null;
}
