/**
 * Global status store — tracks in-flight async operations.
 * Used to show a status bar so the user always knows what's happening.
 */

import { create } from "zustand";

export interface StatusOptions {
  /**
   * The status is a model being opened (#509): after a while the bar says
   * it is still building and offers Cancel, which stops the build.
   */
  opening?: boolean;
}

interface StatusState {
  /** Currently active status message, or null if idle */
  message: string | null;
  /** Timestamp when the current status started */
  startedAt: number | null;
  /** Whether the status is a model being opened, which can be cancelled (#509) */
  opening: boolean;

  /** Set a status message (call when an async operation starts) */
  setStatus: (message: string, options?: StatusOptions) => void;
  /** Clear the status (call when the operation finishes) */
  clearStatus: () => void;
}

export const useStatusStore = create<StatusState>((set) => ({
  message: null,
  startedAt: null,
  opening: false,

  setStatus: (message, options) => set({ message, startedAt: Date.now(), opening: !!options?.opening }),
  clearStatus: () => set({ message: null, startedAt: null, opening: false }),
}));
