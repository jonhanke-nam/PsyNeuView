/**
 * Which automatic layout the graph view opens with: Settings ▸ Appearance ▸
 * Automatic layout (#19).
 *
 * Standard (#607; "Like show_graph" until then, id "showgraph") is the
 * default (#24): every model is arranged the way PsyNeuLink's show_graph()
 * draws it, edges included. Radial and Force are developer-only styles
 * (#607): listed only in Developer mode, while a choice of one already made
 * keeps working. Layered (Dagre) is the
 * fallback while show_graph's answer is on its way, and the one to pick for
 * rows strictly by role. The layout menu on the graph
 * toolbar switches the model you have open, without changing this setting
 * (one control per setting, like the legend's own Show/Hide). Remembered per
 * browser; inside the Mac app the app keeps `psyneuview.` keys across
 * launches. Storage can be blocked, so every access is wrapped and the
 * default stands in.
 */

import { create } from "zustand";
import type { LayoutStyle } from "@/stores/graphSettingsStore";
import { recordSettingChanged } from "@/utils/activityLog";

export const LAYOUT_DEFAULT_KEY = "psyneuview.graph.layoutDefault";
export const DEFAULT_LAYOUT_STYLE: LayoutStyle = "showgraph";

/**
 * The automatic styles, in menu order (#607). The ids are saved in settings
 * and per model, so they keep their original names; only the labels changed.
 * `developer` styles are listed only in Developer mode, in its purple, with
 * tooltips that start "Developer:".
 */
export const LAYOUT_STYLES: { id: LayoutStyle; label: string; hint: string; developer?: boolean }[] = [
  { id: "showgraph", label: "Standard", hint: "The usual arrangement: the one PsyNeuLink's show_graph draws" },
  { id: "layered", label: "Layered", hint: "Rows from inputs at the bottom to outputs at the top" },
  { id: "radial", label: "Radial", hint: "Developer: rings outward from the inputs", developer: true },
  { id: "force", label: "Force", hint: "Developer: connected nodes pulled together", developer: true },
];

/** A style's name in the interface. */
export function layoutStyleLabel(id: LayoutStyle): string {
  return LAYOUT_STYLES.find((s) => s.id === id)?.label ?? id;
}

/** Whether a style is one of the developer-only ones (Radial, Force). */
export function isDeveloperLayoutStyle(id: LayoutStyle): boolean {
  return LAYOUT_STYLES.find((s) => s.id === id)?.developer === true;
}

/**
 * The styles a menu lists (#607): everyone's, the developer ones in Developer
 * mode, and always the one in use, so a choice made before they moved under
 * Developer mode still shows (and works).
 */
export function listedLayoutStyles(developerMode: boolean, inUse: LayoutStyle[] = []) {
  return LAYOUT_STYLES.filter((s) => !s.developer || developerMode || inUse.includes(s.id));
}

/**
 * The words on the switch's Automatic half (#607): just "Automatic" for the
 * default style set in Settings, which adds nothing; otherwise the style is
 * named, as in "Automatic: Layered".
 */
export function automaticButtonText(style: LayoutStyle, defaultStyle: LayoutStyle): string {
  return style === defaultStyle ? "Automatic" : `Automatic: ${layoutStyleLabel(style)}`;
}

export function isLayoutStyle(v: unknown): v is LayoutStyle {
  return LAYOUT_STYLES.some((s) => s.id === v);
}

export function loadLayoutDefault(): LayoutStyle {
  try {
    const stored = localStorage.getItem(LAYOUT_DEFAULT_KEY);
    return isLayoutStyle(stored) ? stored : DEFAULT_LAYOUT_STYLE;
  } catch {
    return DEFAULT_LAYOUT_STYLE;
  }
}

interface GraphLayoutDefaultState {
  style: LayoutStyle;
  setStyle: (style: LayoutStyle) => void;
}

export const useGraphLayoutDefaultStore = create<GraphLayoutDefaultState>((set) => ({
  style: loadLayoutDefault(),
  setStyle: (style) => {
    try {
      localStorage.setItem(LAYOUT_DEFAULT_KEY, style);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("graph-layout-default", style);
    set({ style });
  },
}));
