/**
 * Where the graph view's Legend sits (#593): its corner and offset, shared by
 * the folded Legend button and the open panel (utils/legendAnchor.ts).
 *
 * Two things decide it:
 *  - **Legend starts in**, Settings ▸ Appearance ▸ Canvas controls: the
 *    default corner (top left unless chosen), used on first open and after
 *    Layout ▸ Reset panel layout. Changing it moves a Legend nobody has
 *    moved there at once.
 *  - **Where the person put it**: dragged, or sent to a corner with the
 *    arrow keys. That place wins over the setting until a reset forgets it.
 *
 * Both are remembered per browser; inside the Mac app the app keeps
 * `psyneuview.` keys across launches. Storage can be blocked, so every access
 * is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { DEFAULT_LEGEND_ANCHOR, isCorner, parseAnchor, type Corner, type LegendAnchor } from "@/utils/legendAnchor";

/** The place the person gave it (absent: the setting's corner). */
export const LEGEND_ANCHOR_KEY = "psyneuview.graph.legendAnchor";
/** Settings ▸ Appearance ▸ Canvas controls ▸ Legend starts in. */
export const LEGEND_START_CORNER_KEY = "psyneuview.graph.legendStartCorner";
export const DEFAULT_LEGEND_START_CORNER: Corner = DEFAULT_LEGEND_ANCHOR.corner;

export const LEGEND_START_CORNERS: { id: Corner; label: string; phrase: string }[] = [
  { id: "tl", label: "Top left", phrase: "top-left" },
  { id: "tr", label: "Top right", phrase: "top-right" },
  { id: "bl", label: "Bottom left", phrase: "bottom-left" },
  { id: "br", label: "Bottom right", phrase: "bottom-right" },
];

/** "the top-left corner" and so on, for the reset notice. */
export function cornerPhrase(corner: Corner): string {
  return `the ${LEGEND_START_CORNERS.find((c) => c.id === corner)!.phrase} corner`;
}

/** The setting's corner at the default offset. */
export function startAnchor(corner: Corner): LegendAnchor {
  return { corner, dx: DEFAULT_LEGEND_ANCHOR.dx, dy: DEFAULT_LEGEND_ANCHOR.dy };
}

export function loadLegendStartCorner(): Corner {
  try {
    const stored = localStorage.getItem(LEGEND_START_CORNER_KEY);
    return isCorner(stored) ? stored : DEFAULT_LEGEND_START_CORNER;
  } catch {
    return DEFAULT_LEGEND_START_CORNER;
  }
}

export function loadPlacedAnchor(): LegendAnchor | null {
  try {
    const stored = localStorage.getItem(LEGEND_ANCHOR_KEY);
    if (stored) return parseAnchor(JSON.parse(stored));
  } catch {
    // Blocked or unreadable: none.
  }
  return null;
}

interface LegendAnchorState {
  /** Where it is drawn: the person's place, else the setting's corner. */
  anchor: LegendAnchor;
  /** The setting: the corner it starts in. */
  startCorner: Corner;
  /** The place the person gave it, or null when it follows the setting. */
  placed: LegendAnchor | null;
  /** The person put it at `anchor` (a drag or the arrow keys); remembered. */
  setAnchor: (anchor: LegendAnchor) => void;
  /** Put back a place `placed` held, or null to follow the setting (Reset's Undo). */
  restorePlaced: (placed: LegendAnchor | null) => void;
  /** The setting. A Legend nobody has moved goes there at once. */
  setStartCorner: (corner: Corner) => void;
  /** Forget the person's place: back to the setting's corner (Reset panel layout). */
  reset: () => void;
}

export const useLegendAnchorStore = create<LegendAnchorState>((set, get) => {
  const startCorner = loadLegendStartCorner();
  const placed = loadPlacedAnchor();
  const writePlaced = (p: LegendAnchor | null) => {
    try {
      if (p) localStorage.setItem(LEGEND_ANCHOR_KEY, JSON.stringify(p));
      else localStorage.removeItem(LEGEND_ANCHOR_KEY);
    } catch {
      // Storage blocked: the place holds for this page.
    }
    set({ placed: p, anchor: p ?? startAnchor(get().startCorner) });
  };
  return {
    startCorner,
    placed,
    anchor: placed ?? startAnchor(startCorner),
    setAnchor: (anchor) => writePlaced(anchor),
    restorePlaced: (p) => writePlaced(p),
    setStartCorner: (corner) => {
      if (!isCorner(corner)) return;
      try {
        localStorage.setItem(LEGEND_START_CORNER_KEY, corner);
      } catch {
        // Storage blocked: the choice holds for this page.
      }
      recordSettingChanged("graph-legend-start-corner", corner);
      const p = get().placed;
      set({ startCorner: corner, anchor: p ?? startAnchor(corner) });
    },
    reset: () => writePlaced(null),
  };
});
