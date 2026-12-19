/**
 * How large the run badges ("1/5") and the value pill are on screen:
 * Settings ▸ Appearance ▸ Run Timestep ▸ Badge and value pill size (#609).
 *
 * They used to be 10px inside the graph, so they shrank with the zoom: 6.9px
 * on Stroop zoomed out, about 5px on EGO when it opens (#609 B1). Now they are
 * drawn at this size on screen whatever the zoom, the graph's nodes growing
 * and shrinking around them. 11px by default. Remembered per browser like the
 * other appearance settings; inside the Mac app the app keeps `psyneuview.`
 * keys across launches. Storage can be blocked, so every access is wrapped
 * and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export const CANVAS_MARK_SIZE_KEY = "psyneuview.graph.markSize";
export const DEFAULT_CANVAS_MARK_SIZE = 11;
/** The sizes offered, in px on screen. */
export const CANVAS_MARK_SIZES = [9, 10, 11, 12, 13, 14, 16] as const;

export function isCanvasMarkSize(v: unknown): v is number {
  return typeof v === "number" && (CANVAS_MARK_SIZES as readonly number[]).includes(v);
}

export function loadCanvasMarkSize(): number {
  try {
    const n = Number(localStorage.getItem(CANVAS_MARK_SIZE_KEY));
    return isCanvasMarkSize(n) ? n : DEFAULT_CANVAS_MARK_SIZE;
  } catch {
    return DEFAULT_CANVAS_MARK_SIZE;
  }
}

interface CanvasMarkSizeState {
  size: number;
  setSize: (size: number) => void;
}

export const useCanvasMarkSizeStore = create<CanvasMarkSizeState>((set) => ({
  size: loadCanvasMarkSize(),
  setSize: (size) => {
    if (!isCanvasMarkSize(size)) return;
    try {
      localStorage.setItem(CANVAS_MARK_SIZE_KEY, String(size));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("graph-mark-size", size);
    set({ size });
  },
}));

/**
 * The CSS for a badge or pill that keeps `size` px on screen at `zoom`
 * (#609 B1). The text is set at the on-screen size and the box is scaled by
 * the inverse of the zoom, so the graph's transform brings it back to that
 * size. Scaling (not a larger font) leaves the node's own layout untouched.
 * The zoom comes from the canvas as the `--pnv-canvas-zoom` variable
 * (CanvasZoomVar), so no node redraws as the canvas zooms.
 */
export const COUNTER_ZOOM = "scale(calc(1 / var(--pnv-canvas-zoom, 1)))";
export const MARK_FONT_SIZE = `var(--pnv-canvas-mark-size, ${DEFAULT_CANVAS_MARK_SIZE}px)`;

/**
 * The variables CanvasZoomVar sets on the canvas: its zoom, and the marks'
 * on-screen size in px. A zoom that isn't a positive number counts as 1.
 */
export function canvasMarkVars(zoom: number, size: number): Record<"--pnv-canvas-zoom" | "--pnv-canvas-mark-size", string> {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return { "--pnv-canvas-zoom": String(z), "--pnv-canvas-mark-size": `${size}px` };
}
