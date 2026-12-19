/**
 * How the status bar shows its warning count: Settings ▸ Appearance ▸
 * Status bar ▸ Warnings (#605). "⚠ 1" by default, or "⚠ 1 warning".
 *
 * Remembered per browser (inside the Mac app the app keeps `psyneuview.`
 * keys across launches). Storage can be blocked, so every access is wrapped
 * and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { DEFAULT_WARNING_BADGE_STYLE, isWarningBadgeStyle, type WarningBadgeStyle } from "@/utils/statusBar";

export const STATUS_BAR_WARNINGS_KEY = "psyneuview.appearance.statusBarWarnings";

function load(): WarningBadgeStyle {
  try {
    const stored = localStorage.getItem(STATUS_BAR_WARNINGS_KEY);
    return isWarningBadgeStyle(stored) ? stored : DEFAULT_WARNING_BADGE_STYLE;
  } catch {
    return DEFAULT_WARNING_BADGE_STYLE;
  }
}

interface StatusBarWarningsState {
  style: WarningBadgeStyle;
  setStyle: (style: WarningBadgeStyle) => void;
}

export const useStatusBarWarningsStore = create<StatusBarWarningsState>((set, get) => ({
  style: load(),
  setStyle: (style) => {
    if (!isWarningBadgeStyle(style)) return;
    try {
      localStorage.setItem(STATUS_BAR_WARNINGS_KEY, style);
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    if (get().style !== style) recordSettingChanged("status-bar-warnings", style);
    set({ style });
  },
}));
