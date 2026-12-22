/**
 * Where the code editor's fold tab (‹) sits along its divider (#933, #982).
 *
 * The divider runs the full height of the work area, from the top bar
 * (0) to the window's bottom (`total`). When the bottom panel is docked
 * below and open, the bar between the graph and the panel meets it at
 * `edge`.
 *
 *  - "divider" (default, #982): level with that bar, so the two dividers
 *    and the tab meet in one place, and it moves as the bar is dragged.
 *  - "window": the middle of the whole divider, wherever the bar is.
 *
 * When there is no bar on that side (the bottom panel hidden, collapsed or
 * docked on the right), the tab is in the middle, whichever is chosen. The
 * tab always stays wholly on the divider.
 *
 * Returns the tab's centre, in px from the top of the divider.
 */

export type CodeHandlePlace = "divider" | "window";

export function codeHandleCenter(opts: {
  place: CodeHandlePlace;
  /** The divider's length. */
  total: number;
  /** Where the bar above the bottom panel meets it, or null when it doesn't. */
  edge: number | null;
  /** The tab's length along the divider. */
  along: number;
}): number {
  const { place, total, along } = opts;
  const edge = opts.edge !== null && opts.edge > 0 && opts.edge < total ? opts.edge : null;
  if (place === "window" || edge === null) return total / 2;
  // On the bar, but never past either end of the divider.
  if (total < along) return total / 2;
  return Math.min(Math.max(edge, along / 2), total - along / 2);
}
