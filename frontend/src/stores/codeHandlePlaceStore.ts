/**
 * Where the code editor's fold tab (‹) sits on its divider (#933, #982):
 * Settings ▸ Appearance ▸ Panels ▸ Code editor handle.
 *
 *  - "divider" (default): level with the bar between the graph and the
 *    bottom panel, moving with it.
 *  - "window": centred on the whole divider.
 *
 * With no bar on that side, it is in the middle either way. #933's
 * "graph" (with the graph, the old default) is read as "divider"; a saved
 * "window" is kept.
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
export const DEFAULT_CODE_HANDLE_PLACE: CodeHandlePlace = "divider";

export const CODE_HANDLE_PLACES: { id: CodeHandlePlace; label: string }[] = [
  { id: "divider", label: "At the divider (default)" },
  { id: "window", label: "Middle of the window" },
];

export function isCodeHandlePlace(v: unknown): v is CodeHandlePlace {
  return v === "divider" || v === "window";
}

export function loadCodeHandlePlace(): CodeHandlePlace {
  try {
    const stored = localStorage.getItem(CODE_HANDLE_PLACE_KEY);
    // #982: "graph" (#933's default, now gone) becomes the new default.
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
