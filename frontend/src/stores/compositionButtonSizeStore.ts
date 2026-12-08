/**
 * How big the buttons on a composition are: Settings ▸ Appearance ▸ Canvas
 * controls ▸ Composition button size. (#594)
 *
 * The buttons are an open composition frame's Enter, Inset and Collapse, and
 * a collapsed composition's Expand. They scale with the canvas's zoom like
 * everything else on it; this sets their size at 100%. Medium by default, a
 * little larger than the 28 x 26 px they were (Small keeps those), as they
 * were hard to see and to hit on a big model such as EGO.
 *
 * None of the sizes changes a frame or a node, or moves anything:
 *  - A frame's buttons keep their bottom edge where it was, at the foot of
 *    the header row, and grow upwards into the room above the row, no
 *    further than the frame's outline (the header has 34 px: 8 above the
 *    row, 26 for it). So the header row, the name in it and the frame's
 *    members stay where they were.
 *  - Expand keeps its gap from a collapsed composition's right edge and
 *    grows to the left, into the room the node keeps beside its name.
 *
 * Remembered per browser like the other appearance settings; inside the Mac
 * app the app keeps `psyneuview.` keys across launches. Storage can be
 * blocked, so every access is wrapped and the default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export type CompositionButtonSize = "small" | "medium" | "large";

export const COMPOSITION_BUTTON_SIZE_KEY = "psyneuview.graph.compositionButtonSize";
export const DEFAULT_COMPOSITION_BUTTON_SIZE: CompositionButtonSize = "medium";

/**
 * A button's box and its symbol's size, in pixels at 100% zoom, and the least
 * it is drawn on screen (its height) however far the canvas is zoomed out.
 */
export interface CompositionButtonDims {
  width: number;
  height: number;
  glyph: number;
  minScreen: number;
}

/**
 * The header row's height, Small's button height. The row is laid out at this
 * height whatever the size, so it never grows (see above).
 */
export const COMPOSITION_HEADER_ROW = 26;

/** How far a frame's buttons may grow above the header row: the 8 px between the row and the frame's outline. */
export const COMPOSITION_HEADER_ROOM_ABOVE = 8;

/**
 * The widest Expand may be. A collapsed composition keeps 40 px beside its
 * name for it (MechanismNode's EXPAND_BUTTON_ROOM) and Expand keeps 6 px from
 * the edge, so at 34 px it still stops about 3.5 px short of the name
 * (measured on EGO's EM at 100%; 36 px left 1.6 px).
 */
export const COMPOSITION_EXPAND_MAX_WIDTH = 34;

export const COMPOSITION_BUTTON_SIZES: { id: CompositionButtonSize; label: string; dims: CompositionButtonDims }[] = [
  { id: "small", label: "Small", dims: { width: 28, height: 26, glyph: 15, minScreen: 18 } },
  { id: "medium", label: "Medium", dims: { width: 32, height: 30, glyph: 19, minScreen: 20 } },
  { id: "large", label: "Large", dims: { width: 34, height: 34, glyph: 23, minScreen: 24 } },
];

export function isCompositionButtonSize(v: unknown): v is CompositionButtonSize {
  return v === "small" || v === "medium" || v === "large";
}

/** The box and symbol size for a size (the default's for anything else). */
export function compositionButtonDims(size: CompositionButtonSize): CompositionButtonDims {
  return (
    COMPOSITION_BUTTON_SIZES.find((s) => s.id === size) ??
    COMPOSITION_BUTTON_SIZES.find((s) => s.id === DEFAULT_COMPOSITION_BUTTON_SIZE)!
  ).dims;
}

export function loadCompositionButtonSize(): CompositionButtonSize {
  try {
    const stored = localStorage.getItem(COMPOSITION_BUTTON_SIZE_KEY);
    return isCompositionButtonSize(stored) ? stored : DEFAULT_COMPOSITION_BUTTON_SIZE;
  } catch {
    return DEFAULT_COMPOSITION_BUTTON_SIZE;
  }
}

interface CompositionButtonSizeState {
  size: CompositionButtonSize;
  setSize: (size: CompositionButtonSize) => void;
}

export const useCompositionButtonSizeStore = create<CompositionButtonSizeState>((set) => ({
  size: loadCompositionButtonSize(),
  setSize: (size) => {
    if (!isCompositionButtonSize(size)) return;
    try {
      localStorage.setItem(COMPOSITION_BUTTON_SIZE_KEY, size);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("graph-composition-button-size", size);
    set({ size });
  },
}));

/**
 * Zoomed out, the buttons stop shrinking at their size's `minScreen` on screen
 * (#594): 18 px for Small, 20 for Medium, 24 for Large, so the setting still
 * tells when fitted. Below it they are drawn larger than the zoom would make
 * them, as an overlay at the header's right end, so they never push the
 * layout. Zoomed in, they scale as everything else does. Expand on a
 * collapsed composition has no floor (MechanismNode's ExpandButton): larger
 * than the zoom makes it, it would cover the name or line ends.
 *
 * This is how much larger than the zoom makes it to draw a button `height` px
 * tall at 100%, so it is at least `minScreen` px on screen: 1 when the zoom
 * already makes it that big. Rounded to hundredths, so a component that reads
 * it while the canvas zooms draws again only when it changes.
 */
export function compositionButtonCounterScale(height: number, zoom: number, minScreen: number): number {
  if (!(zoom > 0) || !(height > 0) || !(minScreen > 0)) return 1;
  const k = minScreen / (height * zoom);
  return k <= 1 ? 1 : Math.ceil(k * 100) / 100;
}

/** How far Expand keeps from a collapsed composition's edges, in px at 100%. */
export const EXPAND_INSET = 6;

/**
 * How much larger than the zoom makes it to draw Expand on a collapsed
 * composition (#594). Zoomed out it reaches the same on-screen floor as the
 * frame's buttons, but it grows into the node from its right edge, so it never
 * reaches past the node's edges, where lines end: no larger than the node
 * (less EXPAND_INSET all round) allows. On a node too small for the floor at
 * that zoom, it fills the node's height instead. 1 at 100% and zoomed in.
 */
export function expandCounterScale(
  dims: CompositionButtonDims,
  zoom: number,
  node: { width?: number; height?: number },
): number {
  const k = compositionButtonCounterScale(dims.height, zoom, dims.minScreen);
  if (k <= 1) return 1;
  const caps = [
    node.height ? (node.height - 2 * EXPAND_INSET) / dims.height : Infinity,
    node.width ? (node.width - 2 * EXPAND_INSET) / dims.width : Infinity,
  ];
  const cap = Math.floor(Math.min(...caps) * 100) / 100;
  return Math.max(1, Math.min(k, cap));
}

/** The buttons' box and symbol size in force, for a component. */
export function useCompositionButtonDims(): CompositionButtonDims {
  return compositionButtonDims(useCompositionButtonSizeStore((s) => s.size));
}
