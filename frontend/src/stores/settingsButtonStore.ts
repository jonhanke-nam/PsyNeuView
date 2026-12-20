/**
 * Settings ▸ Appearance ▸ Toolbar ▸ Show Settings button (⚙) (#936).
 *
 * Off by default (owner, 2026-12-20): the toolbar is simpler, and Settings…
 * is always in PsyNeuView ▾ (and ⌘, in the Mac app), whatever this says.
 *
 * Nothing changes silently (docs/design-principles.md): someone who had the
 * gear before gets a one-time note that it is now hidden, with OK and "Keep
 * the ⚙ button" (which turns this on). A new install never sees it. Which
 * kind of start this is, is decided once, the first time this version loads,
 * by whether PsyNeuView has saved anything in this browser before, as the
 * show_graph tab's notice does (#856), and remembered under
 * `SETTINGS_BUTTON_NOTICE_KEY`. Imported early in main.tsx, right after that
 * one, so the check sees only what earlier launches saved.
 *
 * Remembered per browser; inside the Mac app the app keeps `psyneuview.`
 * keys (PagePreferences, #218). Storage can be blocked, so every access is
 * wrapped.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import { hasEarlierPsyNeuViewKeys } from "@/utils/showGraphTabSetting";

/** "shown" puts the ⚙ in the toolbar; anything else, a missing key included, is off. */
export const SETTINGS_BUTTON_KEY = "psyneuview.toolbar.settingsButton";
/**
 * The one-time note: "pending" until it is answered, then "seen"; "none" for
 * a new install, which never sees it. Its presence also means the start has
 * been decided.
 */
export const SETTINGS_BUTTON_NOTICE_KEY = "psyneuview.toolbar.settingsButtonNotice";

export type SettingsButtonNotice = "pending" | "seen" | "none";

type Storage_ = Pick<Storage, "getItem" | "setItem" | "key" | "length">;

function safeStorage(): Storage_ | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSettingsButton(storage: Pick<Storage, "getItem"> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(SETTINGS_BUTTON_KEY) === "shown";
  } catch {
    return false;
  }
}

function write(key: string, value: string, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Storage blocked: kept for this session only.
  }
}

/**
 * The once-only start (#936): for a browser where it has not been decided, an
 * existing user who has not chosen yet gets the note ("pending"); a new
 * install gets none. Either way the gear starts hidden. Returns the note's state.
 */
export function decideSettingsButtonStart(storage: Storage_ | null = safeStorage()): SettingsButtonNotice {
  if (!storage) return "none";
  try {
    const known = storage.getItem(SETTINGS_BUTTON_NOTICE_KEY);
    if (known === "pending" || known === "seen" || known === "none") return known;
    const chosen = storage.getItem(SETTINGS_BUTTON_KEY) !== null;
    const existing = hasEarlierPsyNeuViewKeys(storage, [SETTINGS_BUTTON_KEY, SETTINGS_BUTTON_NOTICE_KEY]);
    const state: SettingsButtonNotice = existing && !chosen ? "pending" : "none";
    write(SETTINGS_BUTTON_NOTICE_KEY, state, storage);
    return state;
  } catch {
    return "none";
  }
}

/** What the note says (#936). */
export const SETTINGS_BUTTON_NOTICE_TITLE = "The ⚙ Settings button is now hidden";

interface State {
  /** The toolbar has the ⚙ Settings button. */
  shown: boolean;
  setShown: (shown: boolean) => void;
  notice: SettingsButtonNotice;
  /** The note was answered (OK, Keep, ×, Escape): never again. */
  dismissNotice: () => void;
}

// Decided first, before this launch's stores save anything.
const startNotice = decideSettingsButtonStart();

export const useSettingsButtonStore = create<State>((set, get) => ({
  shown: loadSettingsButton(),
  setShown: (shown) => {
    write(SETTINGS_BUTTON_KEY, shown ? "shown" : "hidden");
    if (get().shown !== shown) recordSettingChanged("settings-button", shown);
    set({ shown });
  },
  notice: startNotice,
  dismissNotice: () => {
    write(SETTINGS_BUTTON_NOTICE_KEY, "seen");
    set({ notice: "seen" });
  },
}));
