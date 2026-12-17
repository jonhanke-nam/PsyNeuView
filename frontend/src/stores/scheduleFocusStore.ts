/**
 * Bringing a Scheduling section into view (#770): the mark on a node opens the
 * Inspector at that node's, and "See the whole model's schedule" at the
 * composition's. `at` changes each time, so asking twice scrolls twice.
 */
import { create } from "zustand";
import { runCommand } from "@/shortcuts/commands";

interface State {
  /** The node's name in its schedule; null for a composition's own. */
  node: string | null;
  at: number;
  /** The schedule (its path and name) whose form for when a trial ends opens with it; null: none. */
  ending: string | null;
  show: (node: string | null, ending?: string | null) => void;
}

export const useScheduleFocus = create<State>((set) => ({
  node: null,
  at: 0,
  ending: null,
  show: (node, ending = null) => {
    runCommand("inspector.focus");
    set((s) => ({ node, ending, at: s.at + 1 }));
  },
}));
