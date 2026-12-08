/**
 * Which way a self-loop travels round its node: Settings ▸ Appearance ▸ Lines
 * between nodes ▸ Self-loop direction (#597).
 *
 * Downward (the default): the loop leaves the node at its higher point and
 * comes back at its lower one, so its arrowhead points down. Upward reverses
 * it. Only the direction changes: where the loop sits follows show_graph
 * (usually the node's right), in every layout, moving only where that spot
 * would hide something (#464).
 *
 * Remembered per browser, like the gap between lines and other nodes.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { DEFAULT_LOOP_DIRECTION, type LoopDirection } from "@/utils/selfLoop";

export const SELF_LOOP_DIRECTION_KEY = "psyneuview.graph.selfLoopDirection";
export const SELF_LOOP_DIRECTIONS: { value: LoopDirection; label: string }[] = [
  { value: "down", label: "Downward" },
  { value: "up", label: "Upward" },
];

/** A direction, or null for anything else. */
export function toLoopDirection(value: unknown): LoopDirection | null {
  return value === "down" || value === "up" ? value : null;
}

function load(): LoopDirection {
  try {
    return toLoopDirection(localStorage.getItem(SELF_LOOP_DIRECTION_KEY)) ?? DEFAULT_LOOP_DIRECTION;
  } catch {
    return DEFAULT_LOOP_DIRECTION;
  }
}

interface SelfLoopDirectionState {
  direction: LoopDirection;
  setDirection: (d: LoopDirection) => void;
}

export const useSelfLoopDirectionStore = create<SelfLoopDirectionState>((set) => ({
  direction: load(),
  setDirection: (d) => {
    const v = toLoopDirection(d);
    if (!v) return;
    try {
      localStorage.setItem(SELF_LOOP_DIRECTION_KEY, v);
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    recordSettingChanged("self-loop-direction", v);
    set({ direction: v });
  },
}));
