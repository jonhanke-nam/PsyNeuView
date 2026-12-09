/**
 * "Add a controller to this composition…" (#658): which composition the
 * dialog is open for, or null, and whether it is waiting for a click on the
 * graph to pick an output to monitor.
 *
 * A store because the dialog opens from three places (the composition's
 * right-click menu, the canvas's, and the Inspector) and App draws it once,
 * over everything. While picking, the dialog steps aside so the graph can be
 * clicked; GraphCanvas hands the clicked node to `pick`.
 */

import { create } from "zustand";

interface ControllerDialogState {
  /** The composition's variable name, or null when the dialog is closed. */
  composition: string | null;
  /** Waiting for a node on the graph to be clicked. */
  picking: boolean;
  /** The node last clicked while picking, for the dialog to add (its varName). */
  picked: string | null;
  open: (composition: string) => void;
  close: () => void;
  startPicking: () => void;
  pick: (varName: string | null) => void;
  takePicked: () => string | null;
}

export const useControllerDialogStore = create<ControllerDialogState>((set, get) => ({
  composition: null,
  picking: false,
  picked: null,
  open: (composition) => set({ composition, picking: false, picked: null }),
  close: () => set({ composition: null, picking: false, picked: null }),
  startPicking: () => set({ picking: true, picked: null }),
  pick: (varName) => set({ picking: false, picked: varName }),
  takePicked: () => {
    const picked = get().picked;
    if (picked !== null) set({ picked: null });
    return picked;
  },
}));
