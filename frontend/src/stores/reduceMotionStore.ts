/**
 * Whether PsyNeuView moves things: Settings ▸ Appearance ▸ Motion (#637).
 *
 * Remembered per browser (inside the Mac app the app keeps `psyneuview.` keys
 * across launches). Follows the system's reduce-motion request by default,
 * and keeps following it as it changes. While motion is reduced `<html>`
 * carries REDUCE_MOTION_CLASS (utils/reduceMotion.ts). Storage can be blocked,
 * so every access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import {
  DEFAULT_REDUCE_MOTION,
  REDUCED_MOTION_QUERY,
  REDUCE_MOTION_CLASS,
  isReduceMotion,
  motionIsReduced,
  type ReduceMotion,
} from "@/utils/reduceMotion";

export const REDUCE_MOTION_KEY = "psyneuview.appearance.reduceMotion";

function load(): ReduceMotion {
  try {
    const stored = localStorage.getItem(REDUCE_MOTION_KEY);
    return isReduceMotion(stored) ? stored : DEFAULT_REDUCE_MOTION;
  } catch {
    return DEFAULT_REDUCE_MOTION;
  }
}

function systemQuery(): MediaQueryList | null {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(REDUCED_MOTION_QUERY)
    : null;
}

interface ReduceMotionState {
  choice: ReduceMotion;
  /** Whether the system asks for less motion, kept current. */
  systemAsks: boolean;
  /** Whether motion is reduced now: the choice applied to the system's request. */
  reduced: boolean;
  setChoice: (choice: ReduceMotion) => void;
}

function apply(reduced: boolean): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle(REDUCE_MOTION_CLASS, reduced);
}

const initialChoice = load();
const initialSystem = systemQuery()?.matches ?? false;

export const useReduceMotionStore = create<ReduceMotionState>((set, get) => ({
  choice: initialChoice,
  systemAsks: initialSystem,
  reduced: motionIsReduced(initialChoice, initialSystem),
  setChoice: (choice) => {
    if (!isReduceMotion(choice)) return;
    try {
      localStorage.setItem(REDUCE_MOTION_KEY, choice);
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    if (get().choice !== choice) recordSettingChanged("reduce-motion", choice);
    const reduced = motionIsReduced(choice, get().systemAsks);
    apply(reduced);
    set({ choice, reduced });
  },
}));

apply(useReduceMotionStore.getState().reduced);

// The system's request can change while the app is open.
systemQuery()?.addEventListener?.("change", (e) => {
  const { choice } = useReduceMotionStore.getState();
  const reduced = motionIsReduced(choice, e.matches);
  apply(reduced);
  useReduceMotionStore.setState({ systemAsks: e.matches, reduced });
});

/** For script that moves things: whether to move at once instead. */
export function motionReduced(): boolean {
  return useReduceMotionStore.getState().reduced;
}
