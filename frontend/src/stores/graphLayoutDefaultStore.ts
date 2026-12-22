/**
 * Which automatic layout the graph view opens with: Settings ▸ Appearance ▸
 * How models are arranged (#19).
 *
 * #913: two automatic styles for everyone. show_graph's arrangement (id
 * "showgraph") is the default for rc5: every node where PsyNeuLink's
 * show_graph() draws it. Standard (id "layered") is PsyNeuView's own row
 * layout (Dagre): inputs on the bottom, outputs on top, a loop's nodes in rows
 * of their own, spaced like show_graph; it becomes the default after the
 * Standard layout review. Until then nobody's choice is moved
 * (migrateToStandard is kept for that switch, and not called). Radial and Force are also
 * developer-only styles (#607): listed only in Developer mode, while a choice
 * of one already made keeps working. The layout menu on the graph toolbar
 * switches the model you have open, without changing this setting (one
 * control per setting). Remembered per browser; inside the Mac app the app
 * keeps `psyneuview.` keys across launches. Storage can be blocked, so every
 * access is wrapped and the default stands in.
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
  { id: "showgraph", label: "show_graph", hint: "Where PsyNeuLink's show_graph places each node, at the size it draws it. Lines follow show_graph's, moved only where something would be hidden." },
  { id: "layered", label: "Standard", hint: "Rows: inputs on the bottom, outputs on top, a loop's nodes in rows of their own" },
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
 * Developer mode still shows (and works). show_graph's arrangement (#913) is
 * listed also with the show_graph tab on (Settings ▸ Developer), which is for
 * comparing PsyNeuView's graph with show_graph's.
 */
export function listedLayoutStyles(developerMode: boolean, inUse: LayoutStyle[] = [], showGraphTab = false) {
  return LAYOUT_STYLES.filter(
    (s) => !s.developer || developerMode || inUse.includes(s.id) || (s.id === "showgraph" && showGraphTab),
  );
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

/** Set once this browser's choices have been moved to Standard (#913). */
export const STANDARD_MIGRATED_KEY = "psyneuview.graph.standardMigrated";
/** "pending" until the one-time notice about it is shown, then "shown". */
export const STANDARD_NOTICE_KEY = "psyneuview.graph.standardNotice";
const MODEL_STYLES_KEY = "psyneuview.graph.layoutStyleByModel";

/**
 * #913: move a browser's choices of show_graph's arrangement to Standard,
 * once, as the app starts (before anything reads them). A default of
 * show_graph's arrangement (set so, or never set by someone who has used
 * PsyNeuView before, when it was the default) and each model given it become
 * Standard, and the one-time notice is left pending (layoutStandardNotice.ts),
 * so nothing changes without the person being told. Developer mode still
 * offers show_graph's arrangement as a style; a choice of it made after this
 * stays.
 */
export function migrateToStandard(): void {
  try {
    if (localStorage.getItem(STANDARD_MIGRATED_KEY)) return;
    const stored = localStorage.getItem(LAYOUT_DEFAULT_KEY);
    let had = stored === "showgraph";
    if (stored === null) {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i)?.startsWith("psyneuview.")) had = true;
      }
    }
    if (stored === "showgraph") localStorage.setItem(LAYOUT_DEFAULT_KEY, "layered");
    const raw = localStorage.getItem(MODEL_STYLES_KEY);
    if (raw) {
      const all = JSON.parse(raw) as Record<string, { style?: string }>;
      let changed = false;
      for (const choice of Object.values(all ?? {})) {
        if (choice?.style === "showgraph") {
          choice.style = "layered";
          changed = had = true;
        }
      }
      if (changed) localStorage.setItem(MODEL_STYLES_KEY, JSON.stringify(all));
    }
    localStorage.setItem(STANDARD_MIGRATED_KEY, "1");
    if (had) localStorage.setItem(STANDARD_NOTICE_KEY, "pending");
  } catch {
    // Storage blocked: nothing saved to move.
  }
}

export function loadLayoutDefault(): LayoutStyle {
  // #913: for rc5 show_graph's arrangement stays the default, so nothing is
  // moved to Standard yet (migrateToStandard waits for the Standard review).
  try {
    const stored = localStorage.getItem(LAYOUT_DEFAULT_KEY);
    return isLayoutStyle(stored) ? stored : DEFAULT_LAYOUT_STYLE;
  } catch {
    return DEFAULT_LAYOUT_STYLE;
  }
}

/** The default for new models when it is a style of your own (#914): its id. */
export const LAYOUT_DEFAULT_USER_KEY = "psyneuview.graph.layoutDefaultUserStyle";

function loadDefaultUserStyle(): string | null {
  try {
    return localStorage.getItem(LAYOUT_DEFAULT_USER_KEY) || null;
  } catch {
    return null;
  }
}

interface GraphLayoutDefaultState {
  style: LayoutStyle;
  /** A style of your own as the default (#914), drawn in `style`, the built-in it is based on. */
  userStyle: string | null;
  setStyle: (style: LayoutStyle) => void;
  setUserStyle: (id: string, basedOn: LayoutStyle) => void;
}

function remember(style: LayoutStyle, userStyle: string | null) {
  try {
    localStorage.setItem(LAYOUT_DEFAULT_KEY, style);
    if (userStyle) localStorage.setItem(LAYOUT_DEFAULT_USER_KEY, userStyle);
    else localStorage.removeItem(LAYOUT_DEFAULT_USER_KEY);
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

export const useGraphLayoutDefaultStore = create<GraphLayoutDefaultState>((set) => ({
  style: loadLayoutDefault(),
  userStyle: loadDefaultUserStyle(),
  setStyle: (style) => {
    remember(style, null);
    recordSettingChanged("graph-layout-default", style);
    set({ style, userStyle: null });
  },
  setUserStyle: (id, basedOn) => {
    remember(basedOn, id);
    recordSettingChanged("graph-layout-default", "user style");
    set({ style: basedOn, userStyle: id });
  },
}));
