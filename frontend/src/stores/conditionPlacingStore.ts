/**
 * A condition from the Components panel that is on its node, and waits for
 * what it needs: the node it goes by, a number (#770, step C). Drawn by
 * components/graph/ConditionPlacer.tsx. While it waits, a click on a node of
 * the graph names that node.
 */
import { create } from "zustand";

export interface PendingCondition {
  type: string;
  /** "stop": it ends a trial of the composition, and has no node. */
  use: "node" | "ordering" | "stop";
  composition: { name: string; path: string[] };
  owner: { name: string; varName: string } | null;
  /** The variable of the node to start from: an arrow's sender. */
  prefer?: string;
  /** Where the keyboard goes when it is over. */
  returnFocus?: HTMLElement | null;
}

interface State {
  pending: PendingCondition | null;
  /** The node last clicked on the graph; `at` tells two clicks on one node apart. */
  clicked: { varName: string; at: number } | null;
  start: (pending: PendingCondition) => void;
  click: (varName: string) => void;
  end: () => void;
}

export const useConditionPlacing = create<State>((set) => ({
  pending: null,
  clicked: null,
  start: (pending) => set({ pending, clicked: null }),
  click: (varName) => set((s) => ({ clicked: { varName, at: (s.clicked?.at ?? 0) + 1 } })),
  end: () => set({ pending: null, clicked: null }),
}));
