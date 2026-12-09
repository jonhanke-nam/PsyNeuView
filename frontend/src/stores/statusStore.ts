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
  /**
   * The status is a model run (#681): after a while the bar says it is
   * still running and offers Cancel, which stops the run.
   */
  running?: boolean;
}

interface StatusState {
  /** Currently active status message, or null if idle */
  message: string | null;
  /** Timestamp when the current status started */
  startedAt: number | null;
  /** Whether the status is a model being opened, which can be cancelled (#509) */
  opening: boolean;
  /** Whether the status is a model run, which can be stopped (#681) */
  running: boolean;
  /** Stop has been asked for the run (#681) */
  stopping: boolean;

  /** Set a status message (call when an async operation starts) */
  setStatus: (message: string, options?: StatusOptions) => void;
  /** Clear the status (call when the operation finishes) */
  clearStatus: () => void;
  /** Mark the run as being stopped (#681) */
  setStopping: () => void;
}

export const useStatusStore = create<StatusState>((set) => ({
  message: null,
  startedAt: null,
  opening: false,
  running: false,
  stopping: false,

  setStatus: (message, options) =>
    set({ message, startedAt: Date.now(), opening: !!options?.opening, running: !!options?.running, stopping: false }),
  clearStatus: () => set({ message: null, startedAt: null, opening: false, running: false, stopping: false }),
  setStopping: () => set((s) => (s.running ? { stopping: true } : {})),
}));
