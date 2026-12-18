/**
 * Settings ▸ Appearance ▸ Node outlines ▸ Expanded nodes (#866): how a node
 * looks when expanded to show its ports, function and roles.
 *
 *  - Keep the shape (default): it keeps show_graph's shape, a circle stays a
 *    circle, as big as it must be to hold its text (#333, #385).
 *  - Rounded box: a box with rounded corners, in the node's own outline
 *    (a double line stays double), which holds the same text with less width.
 *
 * Either way nothing is cut short, and the graph makes room for it
 * (utils/expandRoom.ts). Remembered per browser; inside the Mac app the app
 * keeps `psyneuview.` keys across launches. Storage can be blocked, so every
 * access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type ExpandedLook = "shape" | "box";

export const EXPANDED_LOOK_KEY = "psyneuview.graph.expandedLook";
export const DEFAULT_EXPANDED_LOOK: ExpandedLook = "shape";

export const EXPANDED_LOOKS: { id: ExpandedLook; label: string }[] = [
  { id: "shape", label: "Keep the shape" },
  { id: "box", label: "Rounded box" },
];

export function isExpandedLook(v: unknown): v is ExpandedLook {
  return v === "shape" || v === "box";
}

export function loadExpandedLook(): ExpandedLook {
  try {
    const stored = localStorage.getItem(EXPANDED_LOOK_KEY);
    return isExpandedLook(stored) ? stored : DEFAULT_EXPANDED_LOOK;
  } catch {
    return DEFAULT_EXPANDED_LOOK;
  }
}

interface ExpandedLookState {
  look: ExpandedLook;
  setLook: (look: ExpandedLook) => void;
}

export const useExpandedLookStore = create<ExpandedLookState>((set) => ({
  look: loadExpandedLook(),
  setLook: (look) => {
    try {
      localStorage.setItem(EXPANDED_LOOK_KEY, look);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("graph-expanded-look", look);
    set({ look });
  },
}));
