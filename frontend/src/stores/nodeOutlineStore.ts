/**
 * How heavy node outlines are: Settings ▸ Appearance ▸ Node outlines. (#42)
 *
 * One setting, the outline width of an ordinary node, in whole pixels; the
 * others follow from it, so they stay heavier at every width:
 *  - INPUT, OUTPUT and CONTROL nodes (when coloured by role): width + 1 px
 *    (+ 4 from #190, + 2 from #42, + 1 since #589: the red and green
 *    outlines read as too heavy);
 *  - a selected or running node: its own outline + 2 px.
 * Whole pixels because Chrome draws a border at whole pixels, rounding down
 * even on Retina: a 3.5 px outline shows as 3 px.
 *
 * Remembered per browser, like the pointer (graphPointerStore): a personal
 * preference on a backend several people may share. Storage can be blocked,
 * so every access is wrapped and the default stands in. Until a width is
 * chosen, the default is RENDERING_DEFAULTS.nodeBorderWidth, which the
 * runtime override (/rendering-defaults.json, #912) may retune at startup
 * (`setDefault`); a width chosen here always wins.
 */

import { create } from "zustand";
import { RENDERING_DEFAULTS } from "@/config/renderingDefaults";
import { recordSettingChanged } from "@/utils/activityLog";

export const NODE_OUTLINE_KEY = "psyneuview.graph.nodeOutline";

export const NODE_OUTLINE_MIN = 1;
export const NODE_OUTLINE_MAX = 6;
/** The widths offered. */
export const NODE_OUTLINE_WIDTHS: number[] = Array.from(
  { length: NODE_OUTLINE_MAX - NODE_OUTLINE_MIN + 1 },
  (_, i) => NODE_OUTLINE_MIN + i,
);
/**
 * How much heavier an INPUT/OUTPUT/CONTROL node's outline is: the one place
 * the red and green role outlines' weight is set (the double ring of a
 * recurrent node draws both its lines at it too). 1 px since #589 (5 px
 * against 4 by default): at 2 px (#42, 6 against 4) and 4 px (#190, 8
 * against 4) the green and red outlines read as too heavy.
 */
export const NODE_OUTLINE_EMPHASIS_EXTRA = 1;
/**
 * The room a node's box keeps for an INPUT/OUTPUT/CONTROL outline above an
 * ordinary one: 2 px, the emphasis outline's weight before #589. The outline
 * lies inside the box, so the box allows for it; keeping the room as it was
 * means a thinner outline changes no node's size, and so no layout (#589).
 */
export const NODE_OUTLINE_EMPHASIS_ROOM = 2;
/** How much heavier a selected or running node's outline is than its own. */
export const NODE_OUTLINE_SELECTED_EXTRA = 2;

/** A whole-pixel width inside the range, or null. */
export function toOutlineWidth(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(NODE_OUTLINE_MAX, Math.max(NODE_OUTLINE_MIN, Math.round(n)));
}

function load(): number | null {
  try {
    return toOutlineWidth(localStorage.getItem(NODE_OUTLINE_KEY));
  } catch {
    return null;
  }
}

interface NodeOutlineState {
  /** The width chosen here, or null for the default. */
  chosen: number | null;
  defaultWidth: number;
  setWidth: (px: number) => void;
  /** The startup override retunes the default, never a chosen width. */
  setDefault: (px: unknown) => void;
}

export const useNodeOutlineStore = create<NodeOutlineState>((set) => ({
  chosen: load(),
  defaultWidth: toOutlineWidth(RENDERING_DEFAULTS.nodeBorderWidth) ?? 2,
  setWidth: (px) => {
    const w = toOutlineWidth(px);
    if (w === null) return;
    try {
      localStorage.setItem(NODE_OUTLINE_KEY, String(w));
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    recordSettingChanged("node-outline", w);
    set({ chosen: w });
  },
  setDefault: (px) => set((s) => ({ defaultWidth: toOutlineWidth(px) ?? s.defaultWidth })),
}));

/** The ordinary outline width in force. */
export function useNodeOutlineWidth(): number {
  return useNodeOutlineStore((s) => s.chosen ?? s.defaultWidth);
}
