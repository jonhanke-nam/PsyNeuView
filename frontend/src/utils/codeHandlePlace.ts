/**
 * Where the code editor's fold tab (‹) sits along its divider (#933).
 *
 * The divider runs the full height of the work area, from the top bar
 * (0) to the window's bottom (`total`). When the bottom panel is docked
 * below and open, its top edge meets the divider at `edge`; that corner,
 * where two dividers meet, is the place the tab must keep clear of.
 *
 *  - "graph": the middle of the graph's segment, [0, edge] (or [0, total]
 *    when there is no edge), so it moves with the bottom panel. When the
 *    segment is short, the tab moves up to stay CORNER_CLEARANCE_PX clear of
 *    the corner; if even that doesn't fit, it sits in the middle of the
 *    segment.
 *  - "window": the middle of the whole divider, unless the edge comes within
 *    STEP_ASIDE_PX of the tab: then the middle of the longer piece.
 *
 * Returns the tab's centre, in px from the top of the divider.
 */

export type CodeHandlePlace = "graph" | "window";

/** The tab keeps at least this far from the corner where the dividers meet. */
export const CORNER_CLEARANCE_PX = 24;
/** "Middle of the window": the tab steps aside when the edge comes this near it. */
export const STEP_ASIDE_PX = 40;

export function codeHandleCenter(opts: {
  place: CodeHandlePlace;
  /** The divider's length. */
  total: number;
  /** Where the bottom panel's top edge meets it, or null when it doesn't. */
  edge: number | null;
  /** The tab's length along the divider. */
  along: number;
}): number {
  const { place, total, along } = opts;
  const edge = opts.edge !== null && opts.edge > 0 && opts.edge < total ? opts.edge : null;
  if (place === "window") {
    const middle = total / 2;
    if (edge === null || Math.abs(edge - middle) >= along / 2 + STEP_ASIDE_PX) return middle;
    return edge >= total - edge ? edge / 2 : edge + (total - edge) / 2;
  }
  const end = edge ?? total;
  const middle = end / 2;
  if (edge === null) return middle;
  // Clear of the corner, as long as the tab stays on the segment.
  const clear = end - CORNER_CLEARANCE_PX - along / 2;
  if (middle <= clear) return middle;
  if (clear >= along / 2) return clear;
  return middle;
}
