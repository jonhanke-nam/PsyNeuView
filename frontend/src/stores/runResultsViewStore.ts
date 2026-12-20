/**
 * Settings ▸ Appearance ▸ Run results (#611).
 *
 *  - Show results as: Cards (default), one card per trial; or Grid, one row
 *    per trial and one column per node, each row opening its card. In Grid,
 *    the grid also stands in for the separate Results table.
 *  - Fold values after: a vector longer than this shows its first values and
 *    "show all N" (12 by default).
 *
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.` keys
 * across launches. Storage can be blocked, so every access is wrapped and the
 * default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { DEFAULT_FOLD_AFTER, FOLD_AFTER_RANGE } from "@/utils/runResultsView";

export type RunResultsView = "cards" | "grid";

export const RUN_RESULTS_VIEW_KEY = "psyneuview.runResults.view";
export const RUN_RESULTS_FOLD_KEY = "psyneuview.runResults.foldAfter";
export const DEFAULT_RUN_RESULTS_VIEW: RunResultsView = "cards";

export const RUN_RESULTS_VIEWS: { id: RunResultsView; label: string }[] = [
  { id: "cards", label: "Cards" },
  { id: "grid", label: "Grid" },
];

export function isRunResultsView(v: unknown): v is RunResultsView {
  return v === "cards" || v === "grid";
}

/** A fold count inside the range, in whole values; null if it isn't one. */
export function toFoldAfter(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(FOLD_AFTER_RANGE.max, Math.max(FOLD_AFTER_RANGE.min, Math.round(n)));
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

export function loadRunResultsView(): RunResultsView {
  const v = read(RUN_RESULTS_VIEW_KEY);
  return isRunResultsView(v) ? v : DEFAULT_RUN_RESULTS_VIEW;
}

export function loadFoldAfter(): number {
  return toFoldAfter(read(RUN_RESULTS_FOLD_KEY)) ?? DEFAULT_FOLD_AFTER;
}

interface RunResultsViewState {
  view: RunResultsView;
  foldAfter: number;
  setView: (view: RunResultsView) => void;
  setFoldAfter: (n: number) => void;
}

export const useRunResultsView = create<RunResultsViewState>((set) => ({
  view: loadRunResultsView(),
  foldAfter: loadFoldAfter(),
  setView: (view) => {
    write(RUN_RESULTS_VIEW_KEY, view);
    recordSettingChanged("run-results-view", view);
    set({ view });
  },
  setFoldAfter: (n) => {
    const foldAfter = toFoldAfter(n) ?? DEFAULT_FOLD_AFTER;
    write(RUN_RESULTS_FOLD_KEY, String(foldAfter));
    recordSettingChanged("run-results-fold-after", String(foldAfter));
    set({ foldAfter });
  },
}));
