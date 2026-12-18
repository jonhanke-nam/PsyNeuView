/**
 * The gap kept between a line and any node it doesn't connect: Settings ▸
 * Appearance ▸ Lines between nodes ▸ Gap between lines and other nodes. (#525)
 *
 * One number, in whole pixels (flow units at 100%). Design principle 3: a line
 * never passes closer than this to a node it doesn't join, so it never
 * touches or crosses that node's outline.
 *  - Auto Layered and Custom: the router keeps this clearance from node
 *    boxes, but never less than its usual ROUTER_CLEARANCE, so the setting
 *    only adds room for routed lines; it halves it where two nodes sit
 *    closer than twice that (#517).
 *  - Like show_graph: a course that comes within the gap of a node is bowed
 *    away by one smooth bend, or rerouted around the node
 *    (utils/separateCourses.ts, `clearCourses`).
 *
 * Remembered per browser, like the line width (edgeLineStore). Replaces the
 * Style tab's "Edge ↔ node clearance" slider; the Graph Style ▾ menu links here.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export const LINE_NODE_GAP_KEY = "psyneuview.graph.lineNodeGap";

export const LINE_NODE_GAP_MIN = 0;
export const LINE_NODE_GAP_MAX = 24;
export const DEFAULT_LINE_NODE_GAP = 8;
/** The gaps offered. */
export const LINE_NODE_GAPS: number[] = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24];

/** The room routed lines kept before the setting (the Style tab's old default): they never get less. */
export const ROUTER_CLEARANCE = 20;

/** The clearance the router keeps for a gap: the gap, but at least ROUTER_CLEARANCE. */
export function routerClearance(gap: number): number {
  return Math.max(gap, ROUTER_CLEARANCE);
}

/** A whole-pixel gap inside the range, or null. */
export function toLineNodeGap(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(LINE_NODE_GAP_MAX, Math.max(LINE_NODE_GAP_MIN, Math.round(n)));
}

function load(): number {
  try {
    return toLineNodeGap(localStorage.getItem(LINE_NODE_GAP_KEY)) ?? DEFAULT_LINE_NODE_GAP;
  } catch {
    return DEFAULT_LINE_NODE_GAP;
  }
}

interface LineNodeGapState {
  gap: number;
  setGap: (px: number) => void;
}

export const useLineNodeGapStore = create<LineNodeGapState>((set) => ({
  gap: load(),
  setGap: (px) => {
    const g = toLineNodeGap(px);
    if (g === null) return;
    try {
      localStorage.setItem(LINE_NODE_GAP_KEY, String(g));
    } catch {
      // Storage blocked: the choice holds for this page only.
    }
    recordSettingChanged("line-node-gap", g);
    set({ gap: g });
  },
}));

/** The gap in force, outside React. */
export function currentLineNodeGap(): number {
  return useLineNodeGapStore.getState().gap;
}
