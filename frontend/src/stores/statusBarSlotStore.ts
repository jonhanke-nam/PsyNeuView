/**
 * Where the app-update notice goes (#522, #605): its own row under the status
 * bar (UpdateNoticeRow), in the same place whether or not a model is open.
 * The row registers its element here; AppUpdateNotice draws into it.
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
