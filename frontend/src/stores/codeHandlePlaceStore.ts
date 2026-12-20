/**
 * Where the code editor's fold tab (‹) sits on its divider (#933):
 * Settings ▸ Appearance ▸ Panels ▸ Code editor handle.
 *
 *  - "graph" (default): centred on the graph's part of the divider, from the
 *    top bar to the bottom panel's edge (or to the window's bottom when the
 *    bottom panel isn't below). It moves with the bottom panel, as the
 *    palette's › and the bottom panel's ⌄ follow the graph's edges.
 *  - "window": centred on the whole divider, and stepping aside to the
 *    longer piece when the bottom panel's edge comes near it.
 *
 * The placement is `codeHandleCenter` in utils/codeHandlePlace.ts.
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys across launches. Storage can be blocked, so every access is wrapped
 * and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import type { CodeHandlePlace } from "@/utils/codeHandlePlace";

export const CODE_HANDLE_PLACE_KEY = "psyneuview.layout.codeHandlePlace";
export const DEFAULT_CODE_HANDLE_PLACE: CodeHandlePlace = "graph";

export const CODE_HANDLE_PLACES: { id: CodeHandlePlace; label: string }[] = [
  { id: "graph", label: "With the graph (default)" },
  { id: "window", label: "Middle of the window" },
];

export function isCodeHandlePlace(v: unknown): v is CodeHandlePlace {
  return v === "graph" || v === "window";
}

export function loadCodeHandlePlace(): CodeHandlePlace {
  try {
    const stored = localStorage.getItem(CODE_HANDLE_PLACE_KEY);
    return isCodeHandlePlace(stored) ? stored : DEFAULT_CODE_HANDLE_PLACE;
  } catch {
    return DEFAULT_CODE_HANDLE_PLACE;
  }
}

interface CodeHandlePlaceState {
  place: CodeHandlePlace;
  setPlace: (place: CodeHandlePlace) => void;
}

export const useCodeHandlePlaceStore = create<CodeHandlePlaceState>((set) => ({
  place: loadCodeHandlePlace(),
  setPlace: (place) => {
    try {
      localStorage.setItem(CODE_HANDLE_PLACE_KEY, place);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("code-handle-place", place);
    set({ place });
  },
}));
