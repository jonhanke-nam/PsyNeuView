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
  /**
   * When the model run in flight started, or null (#681). Kept apart from the
   * message: another task's status coming and going must not hide that a run
   * is still going, or its Cancel.
   */
  runStartedAt: number | null;
  /** Whether the run in flight can be stopped (#681) */
  running: boolean;
  /** Stop has been asked for the run in flight (#681) */
  stopping: boolean;

  /** Set a status message (call when an async operation starts) */
  setStatus: (message: string, options?: StatusOptions) => void;
  /** Clear the status (call when the operation finishes) */
  clearStatus: () => void;
  /** A model run started, or ended (#681) */
  beginRun: () => void;
  endRun: () => void;
  /** Mark the run as being stopped (#681) */
  setStopping: () => void;
}

export const useStatusStore = create<StatusState>((set) => ({
  message: null,
  startedAt: null,
  opening: false,
  runStartedAt: null,
  running: false,
  stopping: false,

  setStatus: (message, options) => set({ message, startedAt: Date.now(), opening: !!options?.opening }),
  clearStatus: () => set({ message: null, startedAt: null, opening: false }),
  beginRun: () => set({ runStartedAt: Date.now(), running: true, stopping: false }),
  endRun: () => set({ runStartedAt: null, running: false, stopping: false }),
  setStopping: () => set((s) => (s.running ? { stopping: true } : {})),
}));
