/**
 * Whether the open model has a Library layout: the arrangement PsyNeuView
 * ships for it (#913), `backend/reference_models/<name>.pnlview.json`. Such a
 * model's first custom layout is called "Library layout", and Developer mode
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
    set({ filePath, info: null });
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
