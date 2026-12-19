/**
 * Zustand store for the object palette sidebar state.
 * Manages favorites, recently-used, search, and UI collapse state.
 * Persists user preferences to localStorage.
 *
 * #553: the Components panel has two states, like the code editor and the
 * bottom panel have two: open (the word list) and folded (the icon strip).
 * It is never hidden outright, so its edge tab is always there to bring it
 * back. Every control does the same thing through `setOpen` / `toggleOpen`:
 * the edge tab, View ▸ Components panel and
 * its key (⌘4), the layout presets and the walkthroughs. `isCompact` is
 * always `!isOpen`; both names are kept for their callers.
 *
 * How it opens (#858): every launch, as Settings ▸ Appearance ▸ Components
 * panel ▸ "How the panel starts" (#113) says: closed, folded to the icon
 * strip, by default. Opening or folding it during a session holds for that
 * session only; it isn't carried over to the next launch. The key that used
 * to remember it (psyneuview_palette_open, #553/#582) is no longer read, and
 * is cleared at load. View ▸ Reset panel layout (`resetOpen`) puts it back as
 * the setting says. The old remembered strip (psyneuview_palette_compact) is
 * no longer read either.
 */

import { RECENT_DEFAULT, RECENT_MAX, RECENT_MIN } from "@/utils/menuSections";
import {
  DEFAULT_RECENT_RULE,
  RECENT_WITHIN_DEFAULT,
  RECENT_WITHIN_MAX,
  isRecentMode,
  isRecentUnit,
  parseLog,
  recordRecent,
  selectRecent,
  type RecentEntry,
  type RecentRule,
} from "@/utils/recents";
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
 * components, off by default, and Recent means: the last N used (3; 1 to
 * 10), those used in the last k minutes or hours (1 hour), or those used
 * this session (utils/recents.ts). Recents are recorded either way, with
 * their times, so turning it on shows them straight away.
 */
export const SHOW_RECENT_KEY = "psyneuview.components.showRecent";
export const RECENT_COUNT_KEY = "psyneuview.components.recentCount";
export const RECENT_MODE_KEY = "psyneuview.components.recentMode";
export const RECENT_WITHIN_KEY = "psyneuview.components.recentWithin";
export const RECENT_UNIT_KEY = "psyneuview.components.recentUnit";
/** When this page was loaded: "this session" starts here. */
export const SESSION_START = Date.now();

function loadString(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveString(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice holds for this page.
  }
}

export function clampRecentWithin(n: number): number {
  return Number.isFinite(n) ? Math.min(RECENT_WITHIN_MAX, Math.max(1, Math.round(n))) : RECENT_WITHIN_DEFAULT;
}

export function loadRecentRule(): RecentRule {
  const mode = loadString(RECENT_MODE_KEY);
  const unit = loadString(RECENT_UNIT_KEY);
  const within = loadString(RECENT_WITHIN_KEY);
  return {
    mode: isRecentMode(mode) ? mode : DEFAULT_RECENT_RULE.mode,
    count: loadRecentCount(),
    within: within === null ? RECENT_WITHIN_DEFAULT : clampRecentWithin(Number(within)),
    unit: isRecentUnit(unit) ? unit : DEFAULT_RECENT_RULE.unit,
  };
}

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
export const LS_RECENTS = "psyneuview_palette_recents";

/** #706: the stored log (names only, before #706) and the list it gives now. */
function initialRecents(): { recentRule: RecentRule; recentLog: RecentEntry[]; recentlyUsed: string[] } {
  const now = Date.now();
  const recentRule = loadRecentRule();
  const recentLog = parseLog(loadJson<unknown>(LS_RECENTS, []), now);
  return { recentRule, recentLog, recentlyUsed: selectRecent(recentLog, recentRule, now, SESSION_START) };
}
/** #858: what used to remember the fold (#553); no longer read or written, cleared at load. */
export const LS_OPEN = "psyneuview_palette_open";

/**
 * #718: the open panel's width, dragged on its edge and remembered with its
 * other remembered state; Reset panel layout forgets it. 220 to 480 px, and
 * never more than 40% of the window (the smaller wins, the minimum above
 * all). The strip's width is its own and doesn't change.
 */
export const LS_PANEL_WIDTH = "psyneuview.components.panelWidth";
export const PANEL_DEFAULT_WIDTH = 260;
export const PANEL_MIN_WIDTH = 220;
export const PANEL_MAX_WIDTH = 480;
export const PANEL_MAX_SHARE = 0.4;

/** The widest the open panel may be in a window this wide. */
export function panelMaxWidth(windowWidth: number): number {
  return Math.max(PANEL_MIN_WIDTH, Math.min(PANEL_MAX_WIDTH, Math.floor(windowWidth * PANEL_MAX_SHARE)));
}

/** A width within the limits, in whole pixels, for a window this wide. */
export function clampPanelWidth(width: number, windowWidth: number): number {
  if (!Number.isFinite(width)) return Math.min(PANEL_DEFAULT_WIDTH, panelMaxWidth(windowWidth));
  return Math.round(Math.min(panelMaxWidth(windowWidth), Math.max(PANEL_MIN_WIDTH, width)));
}

/** The remembered width, or the default; one outside the limits is brought within them. */
export function loadPanelWidth(): number {
  try {
    const raw = localStorage.getItem(LS_PANEL_WIDTH);
    const n = raw === null ? NaN : Number(raw);
    if (Number.isFinite(n)) return Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, n)));
  } catch {
    // Storage blocked: the default stands in.
  }
  return PANEL_DEFAULT_WIDTH;
}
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

/** #858: forget a fold remembered by an older version; it is no longer read. */
function forgetStoredOpen() {
  try {
    localStorage.removeItem(LS_OPEN);
  } catch {
    // Storage blocked: nothing was remembered beyond this page.
  }
}

/**
 * How the panel opens at launch (#858): always as the starting setting says,
 * whatever it was left as last time.
 */
function initialOpen(): boolean {
  forgetStoredOpen();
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
  /** #706: which components count as recent (settings; utils/recents.ts). */
  recentRule: RecentRule;
  setRecentRule: (rule: Partial<RecentRule>) => void;
  /** #706: every component added, with its time, newest first (10 at most, a week at most). */
  recentLog: RecentEntry[];
  /** #706: work out the Recent list again, as time has passed. */
  refreshRecent: () => void;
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
   * #717: counts clicks on the picked component while it is picked. Such a
   * click keeps it picked (Esc, Done or the strip tile end placing), and
   * each one pulses the hint bar's "Still placing" note.
   */
  stillPlacingPulse: number;
  pulseStillPlacing: () => void;
  /**
   * #354: the function being dragged from the panel, while it is dragged, so
   * the mechanisms that can take it glow as they do when it is picked up.
   */
  draggingFunction: string | null;
  setDraggingFunction: (type: string | null) => void;
  /** #770: the same for a condition, and the nodes it can go on. */
  draggingCondition: string | null;
  setDraggingCondition: (type: string | null) => void;

  /** #718: the open panel's width in px, as remembered (the window may hold it narrower). */
  panelWidth: number;
  /** Set the width; `remember` false while a drag is under way, true when it ends. */
  setPanelWidth: (width: number, remember?: boolean) => void;
  /** Back to the default width, forgotten (double-click or Home on the edge; Reset panel layout). */
  resetPanelWidth: () => void;

  setOpen: (open: boolean) => void;
  toggleOpen: () => void;
  /** Open or fold it as the starting setting says, as at launch (View ▸ Reset panel layout). */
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
  /**
   * #893: how this PsyNeuLink wants a ParameterEstimationComposition's search
   * spaces written: "list" (`[1, 2]`, PsyNeuLink 0.20/0.21) or "dict"
   * (`{'bounds': (1, 2)}` and kin, its devel from Dec 2026); null until the
   * model runner has answered.
   */
  pecParameterSpaces: PecSpaceForm | null;
  loadAvailability: () => Promise<void>;
}

export type PecSpaceForm = "list" | "dict";

export const usePaletteStore = create<PaletteState>((set, get) => ({
  ...openState(initialOpen()),
  searchQuery: "",
  expandedNodes: new Set(loadJson<string[]>(LS_EXPANDED, DEFAULT_EXPANDED)),
  favorites: loadJson<string[]>(LS_FAVORITES, []),
  ...initialRecents(),
  compactFlyoutNodeId: null,
  compactFlyoutFromKeyboard: false,
  unavailable: null,
  pecParameterSpaces: null,
  loadAvailability: async () => {
    try {
      const resp = await fetch("/api/palette/availability");
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && typeof data.unavailable === "object") set({ unavailable: data.unavailable });
      if (data?.pec_parameter_spaces === "list" || data?.pec_parameter_spaces === "dict") {
        set({ pecParameterSpaces: data.pec_parameter_spaces });
      }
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
  setRecentRule: (change) => {
    const old = get().recentRule;
    const rule: RecentRule = {
      mode: change.mode !== undefined && isRecentMode(change.mode) ? change.mode : old.mode,
      count: change.count !== undefined ? clampRecentCount(change.count) : old.count,
      within: change.within !== undefined ? clampRecentWithin(change.within) : old.within,
      unit: change.unit !== undefined && isRecentUnit(change.unit) ? change.unit : old.unit,
    };
    if (rule.mode !== old.mode) { saveString(RECENT_MODE_KEY, rule.mode); recordSettingChanged("components-recent-means", rule.mode); }
    if (rule.count !== old.count) { saveString(RECENT_COUNT_KEY, String(rule.count)); recordSettingChanged("components-recent-count", String(rule.count)); }
    if (rule.within !== old.within || rule.unit !== old.unit) {
      saveString(RECENT_WITHIN_KEY, String(rule.within));
      saveString(RECENT_UNIT_KEY, rule.unit);
      recordSettingChanged("components-recent-within", `${rule.within} ${rule.unit}`);
    }
    set({ recentRule: rule, recentlyUsed: selectRecent(get().recentLog, rule, Date.now(), SESSION_START) });
  },
  refreshRecent: () => {
    const next = selectRecent(get().recentLog, get().recentRule, Date.now(), SESSION_START);
    const cur = get().recentlyUsed;
    if (next.length !== cur.length || next.some((t, i) => t !== cur[i])) set({ recentlyUsed: next });
  },
  clearRecent: () => {
    saveString(LS_RECENTS, "[]");
    set({ recentLog: [], recentlyUsed: [] });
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
  stillPlacingPulse: 0,
  pulseStillPlacing: () => set((s) => ({ stillPlacingPulse: s.stillPlacingPulse + 1 })),
  draggingFunction: null,
  setDraggingFunction: (draggingFunction) => set({ draggingFunction }),
  draggingCondition: null,
  setDraggingCondition: (draggingCondition) => set({ draggingCondition }),

  panelWidth: loadPanelWidth(),
  setPanelWidth: (width, remember = true) => {
    const w = Math.round(Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, width)));
    if (remember) {
      try {
        localStorage.setItem(LS_PANEL_WIDTH, String(w));
      } catch {
        // Storage blocked: the width holds for this page.
      }
    }
    if (w !== get().panelWidth) set({ panelWidth: w });
  },
  resetPanelWidth: () => {
    try {
      localStorage.removeItem(LS_PANEL_WIDTH);
    } catch {
      // Storage blocked: nothing was remembered beyond this page.
    }
    set({ panelWidth: PANEL_DEFAULT_WIDTH });
  },

  // #553: one state, open or folded to the strip, whichever control asks.
  // #858: for this session only; the next launch starts as the setting says.
  setOpen: (open) => set(openState(open)),
  toggleOpen: () => get().setOpen(!get().isOpen),
  resetOpen: () => {
    forgetStoredOpen();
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
    const now = Date.now();
    const log = recordRecent(get().recentLog, type, now);
    saveString(LS_RECENTS, JSON.stringify(log));
    set({ recentLog: log, recentlyUsed: selectRecent(log, get().recentRule, now, SESSION_START) });
  },
  openCompactFlyout: (nodeId, fromKeyboard = false) => {
    // #706: "the last k minutes" moves on with the clock.
    get().refreshRecent();
    set({ compactFlyoutNodeId: nodeId, compactFlyoutFromKeyboard: fromKeyboard, flyoutQuery: "" });
  },
  closeCompactFlyout: () => set({ compactFlyoutNodeId: null, compactFlyoutFromKeyboard: false, flyoutQuery: "" }),
  flyoutQuery: "",
  setFlyoutQuery: (flyoutQuery) => set({ flyoutQuery }),
}));
