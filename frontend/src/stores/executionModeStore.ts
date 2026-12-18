/**
 * The one execution mode the Execution tab's Run and Learn share (#868).
 *
 * Until the user picks one, Run uses the install's default for running and
 * Learn the install's default for training, as each did with its own control
 * before (#761). Once a mode is picked, both use it, except that Learn moves
 * to a mode that can train when the one picked can't (the Learning section
 * says so).
 */
import { create } from "zustand";
import type { ExecutionModeInfo } from "@/types/model";
import { pickLearnMode } from "@/utils/learnPlan";

interface State {
  /** The mode the user picked; null until they pick one. */
  chosen: string | null;
  choose: (mode: string) => void;
}

export const useExecutionMode = create<State>((set) => ({
  chosen: null,
  choose: (mode) => set({ chosen: mode }),
}));

/** The mode a run uses. */
export function runModeFor(chosen: string | null, runDefault: string): string {
  return chosen ?? runDefault;
}

/** The mode training uses: the one picked when it can train, else the first that can. */
export function learnModeFor(chosen: string | null, learnDefault: string, modes: ExecutionModeInfo[]): string {
  const wanted = chosen ?? learnDefault;
  return modes.length === 0 ? wanted : pickLearnMode(modes, wanted);
}
