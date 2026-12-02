/**
 * Zustand store for the object palette sidebar state.
 * Manages favorites, recently-used, search, and UI collapse state.
 * Persists user preferences to localStorage.
 *
 * #553: the Components panel has two states, like the code editor and the
 * bottom panel have two: open (the word list) and folded (the icon strip).
 * It is never hidden outright, so its edge tab is always there to bring it
 * back. Every control does the same thing through `setOpen` / `toggleOpen`:
 * the edge tab, the graph toolbar's ◧ button, Layout ▸ Components panel and
 * its key (⌘4), the layout presets and the walkthroughs. `isCompact` is
 * always `!isOpen`; both names are kept for their callers.
 *
 * How it opens: as Settings ▸ Appearance ▸ Components panel says (#113),
 * unless it was folded when last used, which is remembered
 * (psyneuview_palette_open, the key that used to remember it hidden). The
 * old remembered strip (psyneuview_palette_compact) is no longer read.
 */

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

export function loadStripShortcuts(): boolean {
  try {
    const stored = localStorage.getItem(STRIP_SHORTCUTS_KEY);
    return stored === "true" ? true : stored === "false" ? false : DEFAULT_STRIP_SHORTCUTS;
  } catch {
    return DEFAULT_STRIP_SHORTCUTS;
  }
}

/**
 * #395: whether the icon strip shows its tiny headings ("Components" over
 * the category menus, "Recent" over the shortcuts). Settings ▸ Appearance ▸
 * Components panel. Off by default: the icons speak for themselves, and when
 * the shortcuts are shown a thin divider keeps the two groups apart. A stored
 * choice is kept; the `psyneuview.` key lets the Mac app keep it.
 */
export const STRIP_HEADINGS_KEY = "psyneuview.components.stripHeadings";
export const DEFAULT_STRIP_HEADINGS = false;

export function loadStripHeadings(): boolean {
  try {
    const stored = localStorage.getItem(STRIP_HEADINGS_KEY);
    return stored === "true" ? true : stored === "false" ? false : DEFAULT_STRIP_HEADINGS;
  } catch {
    return DEFAULT_STRIP_HEADINGS;
  }
}

const LS_FAVORITES = "psyneuview_palette_favorites";
const LS_RECENTS = "psyneuview_palette_recents";
const LS_OPEN = "psyneuview_palette_open";
const LS_EXPANDED = "psyneuview_palette_expanded";
const MAX_RECENTS = 8;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function loadBool(key: string, fallback: boolean): boolean {
  // Storage can be blocked, or absent (the store is read under vitest, #1287).
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === "true";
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
  /** #395: the strip's "Components" and "Recent" headings (a setting). */
  showStripHeadings: boolean;
  setShowStripHeadings: (show: boolean) => void;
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
  setCompact: (compact: boolean) => void;
  toggleCompact: () => void;
  setSearchQuery: (query: string) => void;
  toggleNode: (nodeId: string) => void;
  expandNode: (nodeId: string) => void;
  collapseNode: (nodeId: string) => void;
  toggleFavorite: (type: string) => void;
  addRecentlyUsed: (type: string) => void;
  openCompactFlyout: (nodeId: string, fromKeyboard?: boolean) => void;
  closeCompactFlyout: () => void;

}

export const usePaletteStore = create<PaletteState>((set, get) => ({
  ...openState(loadComponentsStart() === "open" && loadBool(LS_OPEN, true)),
  searchQuery: "",
  expandedNodes: new Set(loadJson<string[]>(LS_EXPANDED, DEFAULT_EXPANDED)),
  favorites: loadJson<string[]>(LS_FAVORITES, []),
  recentlyUsed: loadJson<string[]>(LS_RECENTS, []),
  compactFlyoutNodeId: null,
  compactFlyoutFromKeyboard: false,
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
  showStripHeadings: loadStripHeadings(),
  setShowStripHeadings: (show) => {
    try {
      localStorage.setItem(STRIP_HEADINGS_KEY, String(show));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("components-strip-headings", String(show));
    set({ showStripHeadings: show });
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
    const recents = [type, ...get().recentlyUsed.filter((t) => t !== type)].slice(0, MAX_RECENTS);
    localStorage.setItem(LS_RECENTS, JSON.stringify(recents));
    set({ recentlyUsed: recents });
  },
  openCompactFlyout: (nodeId, fromKeyboard = false) => set({ compactFlyoutNodeId: nodeId, compactFlyoutFromKeyboard: fromKeyboard }),
  closeCompactFlyout: () => set({ compactFlyoutNodeId: null, compactFlyoutFromKeyboard: false }),
}));
