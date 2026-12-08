/**
 * Where the graph view's Legend sits (#593): its corner and offset, shared by
 * the folded Legend button and the open panel (utils/legendAnchor.ts).
 *
 * Remembered per browser; Layout ▸ Reset panel layout puts it back in the
 * default corner (stores/layoutStore.ts). Storage can be blocked, so every
 * access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { DEFAULT_LEGEND_ANCHOR, parseAnchor, type LegendAnchor } from "@/utils/legendAnchor";

export const LEGEND_ANCHOR_KEY = "psyneuview.graph.legendAnchor";

export function loadLegendAnchor(): LegendAnchor {
  try {
    const stored = localStorage.getItem(LEGEND_ANCHOR_KEY);
    if (stored) return parseAnchor(JSON.parse(stored)) ?? DEFAULT_LEGEND_ANCHOR;
  } catch {
    // Blocked or unreadable: the default.
  }
  return DEFAULT_LEGEND_ANCHOR;
}

interface LegendAnchorState {
  anchor: LegendAnchor;
  /** Put the Legend at `anchor`, and remember it. */
  setAnchor: (anchor: LegendAnchor) => void;
  /** Back to the default corner, forgetting the stored one (Reset panel layout). */
  reset: () => void;
}

export const useLegendAnchorStore = create<LegendAnchorState>((set) => ({
  anchor: loadLegendAnchor(),
  setAnchor: (anchor) => {
    try {
      localStorage.setItem(LEGEND_ANCHOR_KEY, JSON.stringify(anchor));
    } catch {
      // Storage blocked: the place holds for this page.
    }
    set({ anchor });
  },
  reset: () => {
    try {
      localStorage.removeItem(LEGEND_ANCHOR_KEY);
    } catch {
      // Storage blocked: the reset holds for this page.
    }
    set({ anchor: DEFAULT_LEGEND_ANCHOR });
  },
}));
