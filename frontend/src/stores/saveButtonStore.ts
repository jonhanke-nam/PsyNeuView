/**
 * Settings ▸ Appearance ▸ Toolbar ▸ Show Save button (#722).
 *
 * - "auto" (default): hidden while autosave is on, since the model is saved
 *   for you; shown otherwise. Hidden, it takes no room (owner decision 2):
 *   the toolbar changes only when this setting or autosave is changed in
 *   Settings, never while working.
 * - "always": always shown, as before.
 * - "never": never shown.
 *
 * File ▸ Save, ⌘S and the unsaved ● beside the model name are there in every
 * case, so hiding the button never hides unsaved changes.
 *
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys. Storage can be blocked, so every access is wrapped.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type SaveButtonMode = "auto" | "always" | "never";

export const SAVE_BUTTON_KEY = "psyneuview.toolbar.saveButton";
export const DEFAULT_SAVE_BUTTON: SaveButtonMode = "auto";

export const SAVE_BUTTON_MODES: { id: SaveButtonMode; label: string }[] = [
  { id: "auto", label: "Automatic: hidden while autosave is on" },
  { id: "always", label: "Always" },
  { id: "never", label: "Never" },
];

export function isSaveButtonMode(v: unknown): v is SaveButtonMode {
  return v === "auto" || v === "always" || v === "never";
}

export function loadSaveButtonMode(): SaveButtonMode {
  try {
    const stored = localStorage.getItem(SAVE_BUTTON_KEY);
    return isSaveButtonMode(stored) ? stored : DEFAULT_SAVE_BUTTON;
  } catch {
    return DEFAULT_SAVE_BUTTON;
  }
}

/** Whether the toolbar shows the button: "shown", or "gone" (taking no room). */
export function saveButtonState(mode: SaveButtonMode, autosaveOn: boolean): "shown" | "gone" {
  if (mode === "always") return "shown";
  if (mode === "never") return "gone";
  return autosaveOn ? "gone" : "shown";
}

interface State {
  mode: SaveButtonMode;
  setMode: (mode: SaveButtonMode) => void;
}

export const useSaveButtonStore = create<State>((set) => ({
  mode: loadSaveButtonMode(),
  setMode: (mode) => {
    try {
      localStorage.setItem(SAVE_BUTTON_KEY, mode);
    } catch {
      // Storage blocked: kept for this session only.
    }
    recordSettingChanged("save-button", mode);
    set({ mode });
  },
}));
