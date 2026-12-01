/**
 * Where the app-update notice goes (#522): the bar under the toolbar, when
 * there is one.
 *
 * The toolbar's room goes to the model's name, so while a model is open the
 * notice ("Updated to 0.6.18. OK", "PsyNeuView 0.7.0 is available…") sits in
 * the model's bar under the toolbar (DiagnosticPanel), at its right end
 * beside the file-watch status. With no model open there is no such bar, and
 * the toolbar has room: the notice stays there. The bar registers its slot
 * here; AppUpdateNotice draws into it.
 */
import { create } from "zustand";

interface StatusBarSlotState {
  el: HTMLElement | null;
  setEl: (el: HTMLElement | null) => void;
}

export const useStatusBarSlotStore = create<StatusBarSlotState>((set) => ({
  el: null,
  setEl: (el) => set({ el }),
}));
