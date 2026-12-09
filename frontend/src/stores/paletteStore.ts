/**
 * Zustand store for the object palette sidebar state.
 * Manages favorites, recently-used, search, and UI collapse state.
 * Persists user preferences to localStorage.
 *
 * #553: the Components panel has two states, like the code editor and the
 * bottom panel have two: open (the word list) and folded (the icon strip).
 * It is never hidden outright, so its edge tab is always there to bring it
 * back. Every control does the same thing through `setOpen` / `toggleOpen`:
 * the edge tab, Layout ▸ Components panel and
 * its key (⌘4), the layout presets and the walkthroughs. `isCompact` is
 * always `!isOpen`; both names are kept for their callers.
 *
 * How it opens: however it was left, open or folded, like the code editor
 * and the bottom panel (psyneuview_palette_open, the key that used to
 * remember it hidden). Settings ▸ Appearance ▸ Components panel ▸ "How the
 * panel starts" (#113) only decides how it starts when nothing is
 * remembered: on a new install, or after Layout ▸ Reset panel layout, which
 * forgets the remembered state (`resetOpen`). The old remembered strip
 * (psyneuview_palette_compact) is no longer read.
 */

import { RECENT_DEFAULT, RECENT_MAX, RECENT_MIN } from "@/utils/menuSections";
import type { NameMode } from "@/utils/paletteText";
import { create } from "zustand";
import { loadComponentsStart } from "./componentsPanelStartStore";
import { recordSettingChanged } from "@/utils/activityLog";

/**
 * #372: whether the icon strip shows your favourite and recently used
 * components, at the bottom of the strip (under a thin divider, or a small
 * "Recent" heading when the strip's headings are on, #395).
 * Settings ▸ Appearance ▸ Components panel. Off by default: unlabelled
 * shortcuts above the category menus read as more categories. A stored
 * choice is kept; the `psyneuview.` key lets the Mac app keep it.
 */
export const STRIP_SHORTCUTS_KEY = "psyneuview.components.stripShortcuts";
export const DEFAULT_STRIP_SHORTCUTS = false;

/**
 * #706: Settings ▸ Appearance ▸ Components panel ▸ Show recently used
 * components, off by default, and How many to keep (3; 1 to 10). Recents are
 * recorded either way, so turning it on shows them straight away.
 */
export const SHOW_RECENT_KEY = "psyneuview.components.showRecent";
export const RECENT_COUNT_KEY = "psyneuview.components.recentCount";

export function loadShowRecent(): boolean {
  try {
    return localStorage.getItem(SHOW_RECENT_KEY) === "true";
  } catch {
    return false;
  }
}

export function clampRecentCount(n: number): number {
  return Number.isFinite(n) ? Math.min(RECENT_MAX, Math.max(RECENT_MIN, Math.round(n))) : RECENT_DEFAULT;
}

export function loadRecentCount(): number {
  try {
    const stored = localStorage.getItem(RECENT_COUNT_KEY);
    return stored === null ? RECENT_DEFAULT : clampRecentCount(Number(stored));
  } catch {
    return RECENT_DEFAULT;
  }
}

/** #620: advanced components (parts PsyNeuLink usually builds), off by default. */
export const SHOW_ADVANCED_KEY = "psyneuview.components.showAdvanced";

export function loadShowAdvanced(): boolean {
  try {
    return localStorage.getItem(SHOW_ADVANCED_KEY) === "true";
  } catch {
    return false;
  }
}

export function loadStripShortcuts(): boolean {
  try {
    const stored = localStorage.getItem(STRIP_SHORTCUTS_KEY);
    return stored === "true" ? true : stored === "false" ? false : DEFAULT_STRIP_SHORTCUTS;
  } catch {
    return DEFAULT_STRIP_SHORTCUTS;
  }
}

/**
 * #608 decision 3: the names the panel shows, Settings ▸ Appearance ▸
 * Components panel ▸ Names in the panel: PsyNeuLink's class names (the
 * default) or short names within a group. Cosmetic only (paletteText.ts).
 * (The strip's tiny headings and their setting went with #628.)
 */
export const NAME_MODE_KEY = "psyneuview.components.names";
export const DEFAULT_NAME_MODE: NameMode = "full";

/**
 * #608 decision 1: Icon strip labels, Settings ▸ Appearance ▸ Components
 * panel. Off (tooltips only) by default; on, the strip widens to
 * STRIP_LABELLED_WIDTH with a readable label under each category icon.
 * Anyone who had the strip's old headings on (#395, removed with #628) starts
 * with labels on.
 */
export const STRIP_LABELS_KEY = "psyneuview.components.stripLabels";
const OLD_STRIP_HEADINGS_KEY = "psyneuview.components.stripHeadings";
export const STRIP_WIDTH = 48;
export const STRIP_LABELLED_WIDTH = 64;

export function loadStripLabels(): boolean {
  try {
    const stored = localStorage.getItem(STRIP_LABELS_KEY);
    if (stored === "true" || stored === "false") return stored === "true";
    if (localStorage.getItem(OLD_STRIP_HEADINGS_KEY) === "true") {
      localStorage.setItem(STRIP_LABELS_KEY, "true");
      localStorage.removeItem(OLD_STRIP_HEADINGS_KEY);
      return true;
    }
  } catch {
    // Storage blocked: the default stands in.
  }
  return false;
}

export function loadNameMode(): NameMode {
  try {
    const stored = localStorage.getItem(NAME_MODE_KEY);
    return stored === "short" || stored === "full" ? stored : DEFAULT_NAME_MODE;
  } catch {
    return DEFAULT_NAME_MODE;
  }
}

const LS_FAVORITES = "psyneuview_palette_favorites";
const LS_RECENTS = "psyneuview_palette_recents";
/** Whether the panel was left open (true) or folded (false); absent on a new install. */
export const LS_OPEN = "psyneuview_palette_open";
const LS_EXPANDED = "psyneuview_palette_expanded";

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

// Nothing expanded to begin with, so the palette opens short and you expand
// the one category you want (#1135 did the same for the Open menu). Expanding
// all five put ~40 rows on screen before you had chosen anything.
//
// Someone who has used the palette before keeps whatever they left open: this
// is the fallback for when nothing is stored, not an override.
const DEFAULT_EXPANDED: string[] = [];

/** #553: open is the word list, folded is the icon strip; never hidden. */
function openState(open: boolean): { isOpen: boolean; isCompact: boolean } {
  return { isOpen: open, isCompact: !open };
}

/** Remember the fold (#553), as the other panels remember theirs. */
function storeOpen(open: boolean) {
  try {
    localStorage.setItem(LS_OPEN, String(open));
  } catch {
    // Storage blocked: the panel holds its state for this page.
  }
}

/**
 * How the panel opens: as it was left, or as the starting setting says when
 * nothing is remembered (a new install, or after a reset).
 */
function initialOpen(): boolean {
  try {
    const raw = localStorage.getItem(LS_OPEN);
    if (raw === "true" || raw === "false") return raw === "true";
  } catch {
    // Storage blocked: the starting setting stands in.
  }
  return loadComponentsStart() === "open";
}

interface PaletteState {
  /** Open as the word list (true) or folded to the icon strip (false). */
  isOpen: boolean;
  /** Always `!isOpen` (#553): the icon strip is the folded panel. */
  isCompact: boolean;
  searchQuery: string;
  expandedNodes: Set<string>; // set of node IDs that are expanded
  favorites: string[];
  recentlyUsed: string[];
  compactFlyoutNodeId: string | null;
  /** #411: the strip menu was opened from the keyboard, so it takes focus. */
  compactFlyoutFromKeyboard: boolean;
  /** #372: favourites and recents shown in the icon strip (a setting). */
  showStripShortcuts: boolean;
  setShowStripShortcuts: (show: boolean) => void;
  /** #706: the Recent section, off by default (a setting). */
  showRecent: boolean;
  setShowRecent: (show: boolean) => void;
  /** #706: how many recently used components are kept (a setting, 1 to 10). */
  recentCount: number;
  setRecentCount: (n: number) => void;
  /** #706: forget the recently used components. */
  clearRecent: () => void;
  /** #620: the Advanced group: parts PsyNeuLink usually builds for you (a setting). */
  showAdvanced: boolean;
  setShowAdvanced: (show: boolean) => void;
  /** #608 decision 1: labels under the strip's icons (a setting). */
  stripLabels: boolean;
  setStripLabels: (on: boolean) => void;
  /** #608 decision 3: class names or short names (a setting). */
  nameMode: NameMode;
  setNameMode: (mode: NameMode) => void;
  /**
   * #252: a component picked up, waiting for a click on the graph to say
   * where it goes. Clicking a component used to add it at once, wherever the
   * layout put it, sometimes off-screen.
   */
  armed: {
    type: string;
    defaults: Record<string, string>;
    label: string;
    /**
     * #411: picked up from the keyboard. The graph then shows where it would
     * go and takes focus (Enter puts it down, arrows move it, Esc cancels);
     * a function chooses its mechanism with Tab or the arrows. A pick made
     * with the mouse waits for a click, as before.
     */
    viaKeyboard?: boolean;
    /** #411: where keyboard focus goes back to once it is put down or cancelled. */
    returnFocus?: HTMLElement | null;
  } | null;
  setArmed: (armed: PaletteState["armed"]) => void;
  /**
   * #354: the function being dragged from the panel, while it is dragged, so
   * the mechanisms that can take it glow as they do when it is picked up.
   */
  draggingFunction: string | null;
  setDraggingFunction: (type: string | null) => void;

  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  /**
   * Forget how the panel was left and open it as the starting setting says,
   * as on a new install (Layout ▸ Reset panel layout).
   */
  resetOpen: () => void;
  setCompact: (compact: boolean) => void;
  toggleCompact: () => void;
  setSearchQuery: (query: string) => void;
  toggleNode: (nodeId: string) => void;
  expandNode: (nodeId: string) => void;
  collapseNode: (nodeId: string) => void;
  toggleFavorite: (type: string) => void;
  addRecentlyUsed: (type: string) => void;
  openCompactFlyout: (nodeId: string, fromKeyboard?: boolean) => void;
  /** #696: what was typed into a strip menu, which then searches. */
  flyoutQuery: string;
  setFlyoutQuery: (query: string) => void;
  closeCompactFlyout: () => void;
  /**
   * #620, #621: the items this PsyNeuLink can't make, with why, as the model
   * runner answered; null until it has. The panel leaves them out.
   */
  unavailable: Record<string, string> | null;
  loadAvailability: () => Promise<void>;
}

export const usePaletteStore = create<PaletteState>((set, get) => ({
  ...openState(initialOpen()),
  searchQuery: "",
  expandedNodes: new Set(loadJson<string[]>(LS_EXPANDED, DEFAULT_EXPANDED)),
  favorites: loadJson<string[]>(LS_FAVORITES, []),
  recentlyUsed: loadJson<string[]>(LS_RECENTS, []).slice(0, loadRecentCount()),
  compactFlyoutNodeId: null,
  compactFlyoutFromKeyboard: false,
  unavailable: null,
  loadAvailability: async () => {
    try {
      const resp = await fetch("/api/palette/availability");
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && typeof data.unavailable === "object") set({ unavailable: data.unavailable });
    } catch {
      // No answer: the items that need one stay out of the panel.
    }
  },
  showRecent: loadShowRecent(),
  setShowRecent: (show) => {
    try {
      localStorage.setItem(SHOW_RECENT_KEY, String(show));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-show-recent", String(show));
    set({ showRecent: show });
  },
  recentCount: loadRecentCount(),
  setRecentCount: (n) => {
    const count = clampRecentCount(n);
    const recents = get().recentlyUsed.slice(0, count);
    try {
      localStorage.setItem(RECENT_COUNT_KEY, String(count));
      localStorage.setItem(LS_RECENTS, JSON.stringify(recents));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-recent-count", String(count));
    set({ recentCount: count, recentlyUsed: recents });
  },
  clearRecent: () => {
    try {
      localStorage.setItem(LS_RECENTS, "[]");
    } catch {
      // Storage blocked: cleared for this page.
    }
    set({ recentlyUsed: [] });
  },
  showAdvanced: loadShowAdvanced(),
  setShowAdvanced: (show) => {
    try {
      localStorage.setItem(SHOW_ADVANCED_KEY, String(show));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-show-advanced", String(show));
    set({ showAdvanced: show });
  },
  showStripShortcuts: loadStripShortcuts(),
  setShowStripShortcuts: (show) => {
    try {
      localStorage.setItem(STRIP_SHORTCUTS_KEY, String(show));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-strip-shortcuts", String(show));
    set({ showStripShortcuts: show });
  },
  stripLabels: loadStripLabels(),
  setStripLabels: (on) => {
    try {
      localStorage.setItem(STRIP_LABELS_KEY, String(on));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-strip-labels", String(on));
    set({ stripLabels: on });
  },
  nameMode: loadNameMode(),
  setNameMode: (mode) => {
    try {
      localStorage.setItem(NAME_MODE_KEY, mode);
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-names", mode);
    set({ nameMode: mode });
  },
  armed: null,
  setArmed: (armed) => set({ armed }),
  draggingFunction: null,
  setDraggingFunction: (draggingFunction) => set({ draggingFunction }),

  // #553: one state, open or folded to the strip, whichever control asks.
  setOpen: (open) => {
    storeOpen(open);
    set(openState(open));
  },
  toggleOpen: () => get().setOpen(!get().isOpen),
  resetOpen: () => {
    try {
      localStorage.removeItem(LS_OPEN);
    } catch {
      // Storage blocked: nothing was remembered beyond this page.
    }
    set(openState(loadComponentsStart() === "open"));
  },
  setCompact: (compact) => get().setOpen(!compact),
  toggleCompact: () => get().setOpen(!get().isOpen),
  setSearchQuery: (query) => set({ searchQuery: query }),
  toggleNode: (nodeId) => {
    const s = new Set(get().expandedNodes);
    if (s.has(nodeId)) s.delete(nodeId);
    else s.add(nodeId);
    localStorage.setItem(LS_EXPANDED, JSON.stringify([...s]));
    set({ expandedNodes: s });
  },
  expandNode: (nodeId) => {
    const s = new Set(get().expandedNodes);
    s.add(nodeId);
    localStorage.setItem(LS_EXPANDED, JSON.stringify([...s]));
    set({ expandedNodes: s });
  },
  collapseNode: (nodeId) => {
    const s = new Set(get().expandedNodes);
    s.delete(nodeId);
    localStorage.setItem(LS_EXPANDED, JSON.stringify([...s]));
    set({ expandedNodes: s });
  },
  toggleFavorite: (type) => {
    const favs = [...get().favorites];
    const idx = favs.indexOf(type);
    if (idx >= 0) favs.splice(idx, 1);
    else favs.push(type);
    localStorage.setItem(LS_FAVORITES, JSON.stringify(favs));
    set({ favorites: favs });
  },
  addRecentlyUsed: (type) => {
    const recents = [type, ...get().recentlyUsed.filter((t) => t !== type)].slice(0, get().recentCount);
    localStorage.setItem(LS_RECENTS, JSON.stringify(recents));
    set({ recentlyUsed: recents });
  },
  openCompactFlyout: (nodeId, fromKeyboard = false) => set({ compactFlyoutNodeId: nodeId, compactFlyoutFromKeyboard: fromKeyboard, flyoutQuery: "" }),
  closeCompactFlyout: () => set({ compactFlyoutNodeId: null, compactFlyoutFromKeyboard: false, flyoutQuery: "" }),
  flyoutQuery: "",
  setFlyoutQuery: (flyoutQuery) => set({ flyoutQuery }),
}));
