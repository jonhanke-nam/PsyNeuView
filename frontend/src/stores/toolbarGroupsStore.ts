/**
 * What separates the groups of controls on the toolbars: Settings ▸
 * Appearance ▸ Toolbar ▸ Between groups (#607).
 *
 * Space by default: about 12 px between groups, with no vertical lines, on
 * both the main toolbar and the graph toolbar (docs/ui-style-conventions.md,
 * "Toolbar groups"). Lines draws a thin vertical line in that space instead,
 * for anyone who finds the groups easier to tell apart so. Remembered per
 * browser like the other appearance settings; storage can be blocked, so
 * every access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type ToolbarGroups = "space" | "lines";

export const TOOLBAR_GROUPS_KEY = "psyneuview.toolbar.betweenGroups";
export const DEFAULT_TOOLBAR_GROUPS: ToolbarGroups = "space";

export const TOOLBAR_GROUP_CHOICES: { id: ToolbarGroups; label: string }[] = [
  { id: "space", label: "Space" },
  { id: "lines", label: "Lines" },
];

/** The space between two groups, px, whichever is chosen. */
export const TOOLBAR_GROUP_GAP = 12;

export function isToolbarGroups(v: unknown): v is ToolbarGroups {
  return v === "space" || v === "lines";
}

export function loadToolbarGroups(): ToolbarGroups {
  try {
    const stored = localStorage.getItem(TOOLBAR_GROUPS_KEY);
    return isToolbarGroups(stored) ? stored : DEFAULT_TOOLBAR_GROUPS;
  } catch {
    return DEFAULT_TOOLBAR_GROUPS;
  }
}

interface ToolbarGroupsState {
  between: ToolbarGroups;
  setBetween: (v: ToolbarGroups) => void;
}

export const useToolbarGroupsStore = create<ToolbarGroupsState>((set) => ({
  between: loadToolbarGroups(),
  setBetween: (between) => {
    try {
      localStorage.setItem(TOOLBAR_GROUPS_KEY, between);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("toolbar-between-groups", between);
    set({ between });
  },
}));

/**
 * The style of the element that ends one group and starts the next, in a row
 * whose flex gap is `rowGap`: together with the row's two gaps it makes
 * TOOLBAR_GROUP_GAP, so the groups sit the same distance apart on every
 * toolbar. A line is 1 px wide in the middle of that space.
 */
export function groupGapStyle(between: ToolbarGroups, rowGap: number): React.CSSProperties {
  if (between === "lines") {
    const side = (TOOLBAR_GROUP_GAP - 1 - 2 * rowGap) / 2;
    return { width: 1, height: 18, background: "var(--pnv-border-light)", margin: `0 ${side}px`, flexShrink: 0 };
  }
  const width = TOOLBAR_GROUP_GAP - 2 * rowGap;
  return width >= 0 ? { width, flexShrink: 0 } : { width: 0, marginLeft: width, flexShrink: 0 };
}
