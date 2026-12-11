/**
 * Lazy or automatic (#724, like marimo's lazy and autorun): what happens when
 * something a result depends on changes.
 *
 *  - **Mark it out of date** (the default, as before): the old values stay,
 *    dimmed, with a note and one action to bring them up to date.
 *  - **Re-run automatically when it's quick**: a view whose last computation
 *    took less than the limit (2 s by default) is redone by itself, once
 *    typing pauses, if the code builds. Learn never is: training is slow and
 *    changes the weights. A slow or failing one stays marked out of date.
 *
 * Off by default: automatic behaviour only by consent (docs/design-principles.md).
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type OnChangeMode = "mark" | "auto";

export const ON_CHANGE_KEY = "psyneuview.results.onChange";
export const AUTO_LIMIT_KEY = "psyneuview.results.autoLimitSeconds";
export const DEFAULT_ON_CHANGE: OnChangeMode = "mark";
export const DEFAULT_AUTO_LIMIT_SECONDS = 2;
export const AUTO_LIMIT_MIN = 0.5;
export const AUTO_LIMIT_MAX = 60;

export const ON_CHANGE_MODES: { id: OnChangeMode; label: string }[] = [
  { id: "mark", label: "Mark it out of date" },
  { id: "auto", label: "Re-run automatically when it's quick" },
];

export function clampAutoLimit(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_AUTO_LIMIT_SECONDS;
  return Math.max(AUTO_LIMIT_MIN, Math.min(AUTO_LIMIT_MAX, Math.round(n * 10) / 10));
}

function load<T>(key: string, parse: (v: string) => T | null, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v === null) return fallback;
    return parse(v) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

interface AutoRerunState {
  mode: OnChangeMode;
  /** Re-run automatically only when the last computation took less than this. */
  limitSeconds: number;
  setMode: (mode: OnChangeMode) => void;
  setLimitSeconds: (s: number) => void;
}

export const useAutoRerun = create<AutoRerunState>((set) => ({
  mode: load<OnChangeMode>(ON_CHANGE_KEY, (v) => (v === "auto" || v === "mark" ? v : null), DEFAULT_ON_CHANGE),
  limitSeconds: load(AUTO_LIMIT_KEY, (v) => (v.trim() === "" ? null : clampAutoLimit(Number(v))), DEFAULT_AUTO_LIMIT_SECONDS),
  setMode: (mode) => {
    save(ON_CHANGE_KEY, mode);
    recordSettingChanged("results-on-change", mode);
    set({ mode });
  },
  setLimitSeconds: (s) => {
    const n = clampAutoLimit(s);
    save(AUTO_LIMIT_KEY, String(n));
    recordSettingChanged("results-auto-limit", String(n));
    set({ limitSeconds: n });
  },
}));

/**
 * Should view `id` be redone automatically now? Pure, for the unit tests: the
 * setting is automatic, the view allows it (never Learn), its last
 * computation was quick, it can be redone, nothing is busy, and the code
 * builds.
 */
export function shouldAutoRerun(args: {
  mode: OnChangeMode;
  limitSeconds: number;
  automaticView: boolean;
  outOfDate: boolean;
  ready: boolean;
  busy: boolean;
  lastMs: number | null;
  codeBuilds: boolean;
  alreadyTried: boolean;
}): boolean {
  return (
    args.mode === "auto" &&
    args.automaticView &&
    args.outOfDate &&
    args.ready &&
    !args.busy &&
    args.codeBuilds &&
    !args.alreadyTried &&
    args.lastMs !== null &&
    args.lastMs < args.limitSeconds * 1000
  );
}
