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

/** How long a newly shown graph keeps being fitted as it settles. */
export const FIT_SETTLE_MS = 1500;

let shown: { key: string; at: number; touched: boolean } | null = null;
let fitView: (() => void) | null = null;

/** The canvas showed a new graph (`key`) and fitted the view to it. */
export function noteGraphShown(key: string, at: number = Date.now()): void {
  shown = { key, at, touched: false };
}

/** The user panned or zoomed the canvas. */
export function noteUserViewMove(): void {
  if (shown) shown.touched = true;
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
 * request belongs to the graph last shown (asked while it was settling) and
 * the user hasn't moved the view since. Returns whether it fitted.
 */
export function fitShownGraph(requestedAt: number): boolean {
  if (!shown || shown.touched || !fitView) return false;
  if (Math.abs(requestedAt - shown.at) > FIT_SETTLE_MS) return false;
  fitView();
  return true;
}
