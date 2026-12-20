/**
 * The show_graph tab as a developer's setting (#856).
 *
 * The bottom panel's show_graph tab, PsyNeuLink's own drawing of the model,
 * is shown only when Settings ▸ Developer ▸ "Show PsyNeuLink's show_graph
 * tab" is on. Off for a new install; on for an existing user, who had the
 * tab before (owner's decision, 2026-12-19); a choice already made is kept.
 *
 * Nothing changes silently (docs/design-principles.md): an existing user
 * gets a one-time notice that the tab is now a developer's setting, kept on
 * for them, with a button to the setting. A new install never sees it. Which kind of start
 * this is, is decided once, the first time this version loads, by whether
 * PsyNeuView has saved anything in this browser before (any of its storage
 * keys), and remembered under `SHOW_GRAPH_NOTICE_KEY`.
 *
 * Imported early in main.tsx, right after the storage-name migration, so the
 * check sees only what earlier launches saved, not what this launch's stores
 * write as they load. Inside the Mac app, the app puts the saved
 * `psyneuview.` keys back before the page's code runs (PagePreferences), so
 * the check sees them there too. Both keys are `psyneuview.` keys, so the
 * Mac app keeps them across launches.
 *
 * Whether someone had opened the tab before is not known (the chosen bottom
 * tab was never saved), so every existing user keeps the tab, as they had it.
 *
 * Pure functions plus the one start-up step; the store is
 * stores/showGraphTabStore.ts and the notice components/common/ShowGraphTabNotice.tsx.
 */

/** "true" when the tab is shown; anything else, a missing key included, is off. */
export const SHOW_GRAPH_TAB_KEY = "psyneuview.bottomTabs.showGraph";

/**
 * The one-time notice: "pending" until it is dismissed, then "seen"; "none"
 * for a new install, which never sees it. Its presence also means the start
 * has been decided.
 */
export const SHOW_GRAPH_NOTICE_KEY = "psyneuview.bottomTabs.showGraphNotice";

export type NoticeState = "pending" | "seen" | "none";

/** Every prefix PsyNeuView's own storage keys have had (#258's old spelling included). */
export const PSYNEUVIEW_KEY_PREFIXES = ["psyneuview.", "psyneuview_", "psyneuview-", "psynewview_", "psynewview-"];

type Reader = Pick<Storage, "getItem" | "key" | "length">;

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Whether PsyNeuView saved anything here before: an existing user, not a new
 * install. `alsoIgnore`: keys a later once-only start (#936) writes itself.
 */
export function hasEarlierPsyNeuViewKeys(storage: Reader, alsoIgnore: readonly string[] = []): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || key === SHOW_GRAPH_TAB_KEY || key === SHOW_GRAPH_NOTICE_KEY || alsoIgnore.includes(key)) continue;
      if (PSYNEUVIEW_KEY_PREFIXES.some((p) => key.startsWith(p))) return true;
    }
  } catch {
    // Unreadable storage: treat it as a new install; nothing to tell.
  }
  return false;
}

export function readNoticeState(storage: Pick<Storage, "getItem"> | null = safeStorage()): NoticeState | null {
  try {
    const v = storage?.getItem(SHOW_GRAPH_NOTICE_KEY);
    return v === "pending" || v === "seen" || v === "none" ? v : null;
  } catch {
    return null;
  }
}

export function writeNoticeState(state: NoticeState, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(SHOW_GRAPH_NOTICE_KEY, state);
  } catch {
    // Storage blocked: the notice may show again next time. Acceptable.
  }
}

export function loadShowGraphTab(storage: Pick<Storage, "getItem"> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(SHOW_GRAPH_TAB_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveShowGraphTab(on: boolean, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(SHOW_GRAPH_TAB_KEY, String(on));
  } catch {
    // Storage blocked: the choice lasts this session.
  }
}

/**
 * The once-only start (#856): for a browser where it has not been decided,
 * an existing user keeps the tab (the setting starts on, unless a choice was
 * already saved) and gets the notice ("pending"); a new install starts off,
 * with no notice. Returns the notice state.
 */
export function decideShowGraphTabStart(storage: (Reader & Pick<Storage, "setItem">) | null = safeStorage()): NoticeState {
  if (!storage) return "none";
  const known = readNoticeState(storage);
  if (known) return known;
  const existing = hasEarlierPsyNeuViewKeys(storage);
  if (existing) {
    try {
      if (storage.getItem(SHOW_GRAPH_TAB_KEY) === null) saveShowGraphTab(true, storage);
    } catch {
      // Unreadable storage: the default (off) holds.
    }
  }
  const state: NoticeState = existing ? "pending" : "none";
  writeNoticeState(state, storage);
  return state;
}

/** What the notice says (#856). */
export const SHOW_GRAPH_NOTICE_TITLE = "The show_graph tab is now a developer setting";
export const SHOW_GRAPH_SETTING_PATH = "Settings ▸ Developer ▸ Show PsyNeuLink's show_graph tab";

/** The tab's tooltip, and the line at the top of its panel. */
export const SHOW_GRAPH_TAB_NOTE =
  "Developer tab: PsyNeuLink's own drawing of the model, for checking PsyNeuView's graph against it. Purple marks developer things. Turn it off in Settings ▸ Developer.";
