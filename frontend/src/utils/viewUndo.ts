/**
 * Undo and redo for the canvas's automatic re-fits (#533).
 *
 * When its space changes, the canvas re-fits the graph, or nudges a view the
 * user zoomed (hooks/useRefitOnSpaceChange.ts). That moves what they were
 * looking at without their asking, so ⌘Z (and the toolbar's ↩) takes it
 * back: one press restores the zoom and pan from just before it, and Redo
 * puts the re-fit back.
 *
 * Why not a step in History (stores/historyStore.ts): every History step is
 * a whole model state (code, graph, positions, view, save marks), compacted
 * as it ages, listed in the History panel, jumped between, marked by saves
 * and counted by walkthroughs. A view-only step would need its own case in
 * each, and would show in History as a change to the model, which it is not.
 *
 * So re-fits are kept here, on top of the model step that was current when
 * they happened (`step`: that step's identity), and only on top of it:
 *  - Undo takes back a re-fit only while that same model step is still
 *    current and the view is still the re-fit's own. A model edit, an undo
 *    or redo of the model, a pan, a zoom or Fit since then all make the
 *    entry stale; it is dropped, and Undo goes to History as before. So
 *    Undo never skips a model edit or takes one out of order.
 *  - Rapid re-fits (a panel dragged, pausing as it goes) merge into one
 *    entry, from the view before the first to the view after the last.
 *  - Nothing is recorded while History restores a step (an undo's rebuild
 *    can change the canvas's space too): that re-fit belongs to the undo.
 *  - Only a re-fit that follows a layout action is recorded: a panel shown,
 *    hidden, resized or docked elsewhere, the Components panel opened or
 *    folded, the window resized, a trace starting or ending (each calls
 *    `noteLayoutAction`). The canvas also re-fits when a notice comes and
 *    goes in the strip above it, but that is not something to undo, and
 *    recorded it would stand in front of the model's own undo: a ⌘Z right
 *    after a save would take back the "Saved" notice's re-fit instead.
 */

import { create } from "zustand";
import type { Viewport } from "@xyflow/react";
import { useHistoryStore, type Snapshot } from "@/stores/historyStore";
import { useModelStore } from "@/stores/modelStore";

/** What the Undo and Redo tooltips and notices call it. */
export const REFIT_LABEL = "re-fit";

/** Re-fits this close together (ms) merge into one entry. */
export const MERGE_MS = 1000;

/** The model step a re-fit happened on: History's newest step and how many redo steps followed it. */
export interface StepId {
  top: Snapshot | undefined;
  future: number;
}

export interface ViewEntry {
  before: Viewport;
  after: Viewport;
  at: number;
  step: StepId;
  /** How many steps History had then (to know the one step that may follow it). */
  len: number;
  /** The code in the editor when the re-fit happened, typed or not yet a step. */
  source: string;
}

/**
 * Code typed before a re-fit becomes a History step only once its preview
 * rebuilds the model, which can land after the re-fit (#533). That step came
 * first, so it does not make the re-fit stale: an entry is live on its own
 * step, or on the one step that followed it when that step is exactly the
 * code that was in the editor at the re-fit.
 */
function live(e: ViewEntry): boolean {
  const cur = currentStep();
  if (sameStep(e.step, cur)) return true;
  const h = useHistoryStore.getState();
  return (
    cur.future === 0 &&
    e.step.future === 0 &&
    e.step.top !== undefined &&
    e.source !== e.step.top.source &&
    h.past.length === e.len + 1 &&
    h.past[h.past.length - 2] === e.step.top &&
    cur.top?.source === e.source
  );
}

/**
 * Whether ⌘Z should take back the re-fit before any code typed but not yet a
 * step (#533): yes when the editor holds exactly what it held at the re-fit,
 * so all of the typing came before it. Typing after the re-fit is newer, and
 * goes first.
 */
export function refitIsNewerThanTyping(source: string = useModelStore.getState().source): boolean {
  const e = undoableRefit();
  return !!e && e.source === source;
}

interface ViewUndoState {
  undo: ViewEntry[];
  redo: ViewEntry[];
}

export const useViewUndoStore = create<ViewUndoState>(() => ({ undo: [], redo: [] }));

/** The model step that is current now. */
export function currentStep(): StepId {
  const h = useHistoryStore.getState();
  return { top: h.past[h.past.length - 1], future: h.future.length };
}

function sameStep(a: StepId, b: StepId): boolean {
  return a.top === b.top && a.future === b.future;
}

/** Two viewports the same, within a hair (setViewport rounds nothing, but be safe). */
export function sameViewport(a: Viewport, b: Viewport): boolean {
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 1e-4;
}

/** How long after a layout action a re-fit still counts as its doing. */
export const ACTION_MS = 1000;

let lastAction = -Infinity;

/** A layout action that changes the canvas's space happened (see above). */
export function noteLayoutAction(now: number = Date.now()): void {
  lastAction = now;
}

/**
 * Whether a change in the run's trace is the user's own layout action
 * (#533): only a trace starting, which the user does by running. A trace
 * going away follows an edit (the results went stale) or a new model, and
 * a re-fit it causes is not Undo's to take back: one ⌘Z after an edit takes
 * back the edit (#366).
 */
export function traceChangeIsLayoutAction(hadTrace: boolean, hasTrace: boolean): boolean {
  return !hadTrace && hasTrace;
}

/**
 * The model was edited (#533): a re-fit from here on follows the edit or its
 * knock-on effects (a trace going, a notice, a preview landing), not a layout
 * action the user took before it, so it is not recorded for Undo. A layout
 * action after the edit (type, then resize a panel) still is.
 */
export function noteModelEdited(): void {
  lastAction = -Infinity;
}

/** For tests: forget the last layout action. */
export function resetLayoutAction(): void {
  lastAction = -Infinity;
}

let read: (() => Viewport) | null = null;
let apply: ((v: Viewport) => void) | null = null;

/** The canvas's viewport, to read and to set. Returns the unregister function. */
export function registerViewport(r: () => Viewport, a: (v: Viewport) => void): () => void {
  read = r;
  apply = a;
  return () => {
    if (read === r) read = null;
    if (apply === a) apply = null;
  };
}

/** Forget every re-fit: the view was moved some other way. */
export function clearViewUndo(): void {
  const s = useViewUndoStore.getState();
  if (s.undo.length || s.redo.length) useViewUndoStore.setState({ undo: [], redo: [] });
}

/**
 * A re-fit moved the view from `before` to `after`; recorded when it follows
 * a layout action (within ACTION_MS). Merged into the last
 * entry when it follows straight on from it (same model step, within
 * MERGE_MS, starting where that one ended). Clears what Redo could put back.
 */
export function recordRefit(
  before: Viewport,
  after: Viewport,
  now: number = Date.now(),
  source: string = useModelStore.getState().source,
): void {
  if (sameViewport(before, after)) return;
  if (useHistoryStore.getState().isRestoring) return;
  if (now - lastAction > ACTION_MS) return;
  const step = currentStep();
  const { undo } = useViewUndoStore.getState();
  const last = undo[undo.length - 1];
  if (last && sameStep(last.step, step) && now - last.at <= MERGE_MS && sameViewport(last.after, before)) {
    useViewUndoStore.setState({ undo: [...undo.slice(0, -1), { ...last, after, at: now, source }], redo: [] });
    return;
  }
  // Entries from an earlier model step can never be undone now.
  const kept = undo.filter((e) => sameStep(e.step, step));
  const len = useHistoryStore.getState().past.length;
  useViewUndoStore.setState({ undo: [...kept, { before, after, at: now, step, len, source }], redo: [] });
}

/** The re-fit Undo would take back now, or null. */
export function undoableRefit(s: ViewUndoState = useViewUndoStore.getState()): ViewEntry | null {
  const e = s.undo[s.undo.length - 1];
  return e && live(e) ? e : null;
}

/** The re-fit Redo would put back now, or null. */
export function redoableRefit(s: ViewUndoState = useViewUndoStore.getState()): ViewEntry | null {
  const e = s.redo[s.redo.length - 1];
  return e && live(e) ? e : null;
}

/**
 * Undo the last re-fit, if it is still the last thing that happened to the
 * view on this model step. Returns whether it did; when not, Undo goes to
 * History.
 */
export function undoRefit(): boolean {
  const e = undoableRefit();
  if (!e || !apply) {
    clearViewUndo();
    return false;
  }
  if (read && !sameViewport(read(), e.after)) {
    // The view was moved since (a pan, a zoom, Fit): the re-fit is not the last thing to undo.
    clearViewUndo();
    return false;
  }
  apply(e.before);
  const { undo, redo } = useViewUndoStore.getState();
  useViewUndoStore.setState({ undo: undo.slice(0, -1), redo: [...redo, e] });
  return true;
}

/** Redo the re-fit Undo last took back. Returns whether it did. */
export function redoRefit(): boolean {
  const e = redoableRefit();
  if (!e || !apply) {
    if (useViewUndoStore.getState().redo.length) useViewUndoStore.setState({ redo: [] });
    return false;
  }
  if (read && !sameViewport(read(), e.before)) {
    clearViewUndo();
    return false;
  }
  apply(e.after);
  const { undo, redo } = useViewUndoStore.getState();
  useViewUndoStore.setState({ undo: [...undo, e], redo: redo.slice(0, -1) });
  return true;
}
