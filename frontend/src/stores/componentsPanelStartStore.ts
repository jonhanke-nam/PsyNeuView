/**
 * How the Components panel starts: Settings ▸ Appearance. (#113)
 *
 * Open as the narrow icon strip by default (#345), or as the word list (the
 * search box and the sections, folded closed). A stored choice is kept. This
 * setting decides how the panel starts on a new install, and after Reset
 * panel layout (#582); otherwise it opens however it was left, open or folded
 * (paletteStore.ts). The panel's own ◀/› tab (and ◧, ⌘4) opens or folds it
 * without changing the setting (one control per setting). Remembered per
 * browser; inside the Mac app the app keeps `psyneuview.` keys across
 * launches. Storage can be blocked, so every access is wrapped and the
 * default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type ComponentsStart = "open" | "strip";

export const COMPONENTS_START_KEY = "psyneuview.components.start";
export const DEFAULT_COMPONENTS_START: ComponentsStart = "strip";

export const COMPONENTS_STARTS: { id: ComponentsStart; label: string }[] = [
  { id: "strip", label: "Starts as the icon strip" },
  { id: "open", label: "Starts open, as the word list" },
];

export function isComponentsStart(v: unknown): v is ComponentsStart {
  return v === "open" || v === "strip";
}

export function loadComponentsStart(): ComponentsStart {
  try {
    const stored = localStorage.getItem(COMPONENTS_START_KEY);
    return isComponentsStart(stored) ? stored : DEFAULT_COMPONENTS_START;
  } catch {
    return DEFAULT_COMPONENTS_START;
  }
}

interface ComponentsStartState {
  start: ComponentsStart;
  setStart: (start: ComponentsStart) => void;
}

export const useComponentsStartStore = create<ComponentsStartState>((set) => ({
  start: loadComponentsStart(),
  setStart: (start) => {
    try {
      localStorage.setItem(COMPONENTS_START_KEY, start);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-start", start);
    set({ start });
  },
}));
