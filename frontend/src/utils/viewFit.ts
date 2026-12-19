/**
 * Fitting the view to a graph that settles late (#501).
 *
 * The canvas fits the view when a graph is newly shown (a model opened, a
 * view or layout switched), and keeps fitting for the next moment and a half
 * while it settles (GraphCanvas). After that, changes are edits and leave the
 * view alone. show_graph's layout for a model just opened in Auto can land
 * later than that on a slow machine, and the graph then moved out of a view
 * fitted to the stand-in layout: most of it off-screen.
 *
 * Such an answer fits the view too, unless the user has panned or zoomed
 * since the graph was shown: then the view is theirs and stays put.
 */

import { clearViewUndo } from "./viewUndo";

/** How long a newly shown graph keeps being fitted as it settles. */
export const FIT_SETTLE_MS = 1500;

let shown: { key: string; at: number; touched: boolean } | null = null;
let fitView: (() => void) | null = null;
// #533: whether the view is the user's (panned or zoomed since the last fit),
// for the re-fit when the canvas's space changes.
let viewIsUsers = false;
// #895: how many times the user has panned or zoomed, so a fit asked for
// before a layout lands can tell whether the view became theirs meanwhile.
let userViewMoves = 0;

/** The canvas showed a new graph (`key`) and fitted the view to it. */
export function noteGraphShown(key: string, at: number = Date.now()): void {
  shown = { key, at, touched: false };
  viewIsUsers = false;
}

/**
 * The user panned or zoomed the canvas. A re-fit before it is no longer the
 * last thing that happened to the view, so Undo no longer takes it back
 * (#533, utils/viewUndo.ts).
 */
export function noteUserViewMove(): void {
  userViewMoves++;
  if (shown) shown.touched = true;
  viewIsUsers = true;
  clearViewUndo();
}

/**
 * Undo took a re-fit back (#533): the view it restored is one the user
 * chose, so the next change of space keeps it (nudging only what it hides).
 */
export function noteViewRestoredByUndo(): void {
  userViewMoves++;
  if (shown) shown.touched = true;
  viewIsUsers = true;
}

/**
 * The view was fitted (Fit, ⌘9, the canvas menu, or the app's own fit): it
 * is the app's again, so a change of space re-fits it (#533).
 */
export function noteViewFitted(): void {
  viewIsUsers = false;
}

/** The user has panned or zoomed since the view was last fitted (#533). */
export function isViewUsers(): boolean {
  return viewIsUsers;
}

/** How many times the user has panned or zoomed so far (#895). */
export function userViewMoveCount(): number {
  return userViewMoves;
}

/** The canvas's fit, for `fitShownGraph`. Returns the unregister function. */
export function registerViewFit(fit: () => void): () => void {
  fitView = fit;
  return () => {
    if (fitView === fit) fitView = null;
  };
}

/**
 * A layout asked for at `requestedAt` has landed: fit the view to it if the
 * request belongs to the graph last shown (asked before it was shown or while
 * it was settling, not by an edit made later) and the user hasn't moved the
 * view since. Returns whether it fitted.
 *
 * #895: a show_graph layout asked for before the graph was shown counts too.
 * Switching Layout to Auto shows the graph again (it fits), and the answer
 * may have been asked for while the graph was still in Custom.
 */
export function fitShownGraph(requestedAt: number): boolean {
  if (!shown || shown.touched || !fitView) return false;
  if (requestedAt - shown.at > FIT_SETTLE_MS) return false;
  fitView();
  return true;
}
