/**
 * Whether the open model has a Library layout: the arrangement PsyNeuView
 * ships for it (#913), `backend/reference_models/<name>.pnlview.json`. Custom ▾
 * always lists it, as "Library layout"; only the shipped one is ever called
 * that (#991): `libraryToken` names the model's layout file that holds it as
 * shipped, if any does. Developer mode
 * offers Custom ▾ ▸ Save as this model's Library layout… (greyed out, with
 * the reason, when PsyNeuView isn't running from a checkout of its code).
 */

import { create } from "zustand";

export interface LibraryLayoutInfo {
  shipped: boolean;
  /** The shipped file, as named in PsyNeuView's repository. */
  file: string | null;
  canSave: boolean;
  reason: string | null;
  /** Which of the model's layout files is its Library layout, as shipped (#991), or null when none is. */
  libraryToken?: string | null;
}

interface State {
  filePath: string | null;
  info: LibraryLayoutInfo | null;
  refresh: (filePath: string | null) => Promise<void>;
}

export const useLibraryLayoutStore = create<State>((set, get) => ({
  filePath: null,
  info: null,
  refresh: async (filePath) => {
    // The same model asked again (its layouts changed): keep what is known
    // until the answer comes, so Custom ▾'s names don't flicker.
    if (get().filePath !== filePath) set({ filePath, info: null });
    if (!filePath) return;
    try {
      const r = await fetch(`/api/model/library-layout?file_path=${encodeURIComponent(filePath)}`);
      if (!r.ok) return;
      const info = (await r.json()) as LibraryLayoutInfo;
      if (get().filePath === filePath) set({ info });
    } catch {
      // Not known: treated as having none.
    }
  },
}));
