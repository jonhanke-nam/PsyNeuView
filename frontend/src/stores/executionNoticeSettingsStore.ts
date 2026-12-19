/**
 * Settings ▸ Appearance ▸ Execution notice (#906): when the running-status
 * notice (#882, components/common/ExecutionNotice.tsx) shows, how its timer
 * reads, which finished runs it reports, and when that report closes.
 *
 *  - Show the notice after: 0.5 s by default, 0 (straight away) to 10 s, in
 *    tenths. Appearing at once would flash a card on and off for every
 *    split-second run, so the default waits half a second.
 *  - Show tenths of a second: yes by default ("3.4 s so far"), under a
 *    minute; from a minute on it reads in whole seconds either way.
 *  - Show "Finished" for runs of at least: 5 s by default, 0 (every run) to
 *    60 s. Quick runs end quietly; their results are in the Execution tab.
 *  - Close the finished notice after: 10 s by default, 3 s to 60 s, or Never.
 *
 * A notice that needs the user (they stopped it, it hit its limit, it ended
 * with an error, or it offers Run the rest) always shows: that is not a
 * setting, so a warning can't be turned off by mistake.
 *
 * Remembered per browser; inside the Mac app, the app keeps `psyneuview.`
 * keys across launches (PagePreferences, #218). Storage can be blocked, so
 * every access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export const NOTICE_SHOW_AFTER_KEY = "psyneuview.executionNotice.showAfterS";
export const NOTICE_TENTHS_KEY = "psyneuview.executionNotice.tenths";
export const NOTICE_FINISHED_MIN_KEY = "psyneuview.executionNotice.finishedMinS";
export const NOTICE_CLOSE_AFTER_KEY = "psyneuview.executionNotice.closeAfterS";

export const SHOW_AFTER = { min: 0, max: 10, step: 0.1, default: 0.5 } as const;
export const FINISHED_MIN = { min: 0, max: 60, step: 1, default: 5 } as const;
export const CLOSE_AFTER = { min: 3, max: 60, step: 1, default: 10 } as const;
export const DEFAULT_TENTHS = true;
/** Stored for "Never" under Close the finished notice after. */
const NEVER = "never";

type Range = { min: number; max: number; step: number };

/** A number inside the range, on its step (tenths or whole seconds), or null. */
export function toSetting(value: unknown, r: Range): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.min(r.max, Math.max(r.min, n));
  const stepped = Math.round(clamped / r.step) * r.step;
  // 0.1 steps: keep one decimal, so 0.30000000000000004 is 0.3.
  return Math.round(stepped * 10) / 10;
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

export interface NoticeSettings {
  /** Seconds a run or learning goes on before the notice shows. */
  showAfterS: number;
  /** Whether the timer shows tenths of a second, under a minute. */
  tenths: boolean;
  /** "Finished" shows only for runs at least this long, in seconds. */
  finishedMinS: number;
  /** Seconds in view before the finished notice closes; null: never. */
  closeAfterS: number | null;
}

export function loadNoticeSettings(): NoticeSettings {
  const tenths = read(NOTICE_TENTHS_KEY);
  const close = read(NOTICE_CLOSE_AFTER_KEY);
  return {
    showAfterS: toSetting(read(NOTICE_SHOW_AFTER_KEY), SHOW_AFTER) ?? SHOW_AFTER.default,
    tenths: tenths === "yes" ? true : tenths === "no" ? false : DEFAULT_TENTHS,
    finishedMinS: toSetting(read(NOTICE_FINISHED_MIN_KEY), FINISHED_MIN) ?? FINISHED_MIN.default,
    closeAfterS: close === NEVER ? null : (toSetting(close, CLOSE_AFTER) ?? CLOSE_AFTER.default),
  };
}

interface State extends NoticeSettings {
  setShowAfterS: (s: number) => void;
  setTenths: (on: boolean) => void;
  setFinishedMinS: (s: number) => void;
  setCloseAfterS: (s: number | null) => void;
}

export const useExecutionNoticeSettings = create<State>((set) => ({
  ...loadNoticeSettings(),
  setShowAfterS: (s) => {
    const v = toSetting(s, SHOW_AFTER) ?? SHOW_AFTER.default;
    write(NOTICE_SHOW_AFTER_KEY, String(v));
    recordSettingChanged("execution-notice-show-after", v);
    set({ showAfterS: v });
  },
  setTenths: (on) => {
    write(NOTICE_TENTHS_KEY, on ? "yes" : "no");
    recordSettingChanged("execution-notice-tenths", on ? "yes" : "no");
    set({ tenths: on });
  },
  setFinishedMinS: (s) => {
    const v = toSetting(s, FINISHED_MIN) ?? FINISHED_MIN.default;
    write(NOTICE_FINISHED_MIN_KEY, String(v));
    recordSettingChanged("execution-notice-finished-min", v);
    set({ finishedMinS: v });
  },
  setCloseAfterS: (s) => {
    const v = s == null ? null : (toSetting(s, CLOSE_AFTER) ?? CLOSE_AFTER.default);
    write(NOTICE_CLOSE_AFTER_KEY, v == null ? NEVER : String(v));
    recordSettingChanged("execution-notice-close-after", v ?? NEVER);
    set({ closeAfterS: v });
  },
}));
