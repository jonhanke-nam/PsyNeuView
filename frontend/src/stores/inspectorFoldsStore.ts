/**
 * Which of the Inspector's sections are folded (#770): remembered per
 * browser, for every node, so someone working on the schedule can fold what is
 * above it once. Every section starts as it always has, until it is folded.
 */
import { create } from "zustand";

export const INSPECTOR_FOLDS_KEY = "psyneuview.inspector.folds";

function load(): Record<string, boolean> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(INSPECTOR_FOLDS_KEY) ?? "{}");
    if (!kept || typeof kept !== "object" || Array.isArray(kept)) return {};
    return Object.fromEntries(Object.entries(kept).filter(([, open]) => typeof open === "boolean"));
  } catch {
    return {};
  }
}

interface State {
  /** Section → whether it is open; one that isn't here hasn't been folded or opened. */
  open: Record<string, boolean>;
  setOpen: (section: string, open: boolean) => void;
}

export const useInspectorFolds = create<State>((set, get) => ({
  open: load(),
  setOpen: (section, open) => {
    const next = { ...get().open, [section]: open };
    set({ open: next });
    try {
      localStorage.setItem(INSPECTOR_FOLDS_KEY, JSON.stringify(next));
    } catch {
      // Storage blocked: it holds for this page.
    }
  },
}));
