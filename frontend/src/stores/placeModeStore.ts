/**
 * After placing a component: Settings ▸ General ▸ Editing the graph (#696).
 *
 * - "keep" (default): a component picked up in the Components panel stays
 *   picked up, so every click on the graph places another, until Esc,
 *   Done, or a click on the strip tile; picking something else switches, and
 *   a click on the picked item again keeps it picked (#717). A projection
 *   stays ready for the next pair of nodes; a function for the next mechanism.
 * - "once": one placement, then the pick is put back (Option-click still
 *   places several, as before).
 *
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys. Storage can be blocked, so every access is wrapped.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type PlaceMode = "keep" | "once";

export const PLACE_MODE_KEY = "psyneuview.graph.placeMode";
export const DEFAULT_PLACE_MODE: PlaceMode = "keep";

export const PLACE_MODES: { id: PlaceMode; label: string }[] = [
  { id: "keep", label: "Keep placing until Esc" },
  { id: "once", label: "Place once" },
];

export function isPlaceMode(v: unknown): v is PlaceMode {
  return v === "keep" || v === "once";
}

export function loadPlaceMode(): PlaceMode {
  try {
    const stored = localStorage.getItem(PLACE_MODE_KEY);
    return isPlaceMode(stored) ? stored : DEFAULT_PLACE_MODE;
  } catch {
    return DEFAULT_PLACE_MODE;
  }
}

/** Whether the pick stays picked up after this placement. */
export function keepsPicked(mode: PlaceMode, altKey: boolean): boolean {
  return mode === "keep" || altKey;
}

interface State {
  mode: PlaceMode;
  setMode: (mode: PlaceMode) => void;
}

export const usePlaceModeStore = create<State>((set) => ({
  mode: loadPlaceMode(),
  setMode: (mode) => {
    try {
      localStorage.setItem(PLACE_MODE_KEY, mode);
    } catch {
      // Storage blocked: kept for this session only.
    }
    recordSettingChanged("place-mode", mode);
    set({ mode });
  },
}));
