/**
 * Placing show_graph's picture in the show_graph tab (#526).
 *
 * The picture is drawn at `zoom` and moved by `pan`, the offset of its
 * top-left corner from the panel's top-left corner, in screen pixels.
 * Fit scales it to the panel, up or down, keeping its proportions with a
 * small margin, and centres it; any other zoom is centred too.
 */

export interface Size {
  w: number;
  h: number;
}

export interface Placement {
  zoom: number;
  pan: { x: number; y: number };
}

/** The empty space Fit leaves on each side, in screen pixels. */
export const FIT_MARGIN = 12;

/** How far the user can zoom out and in. Fit may go below the minimum for a very large picture. */
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

/** Fit never goes below this, so a huge picture still shows as something. */
export const FIT_FLOOR = 0.01;

function usable(s: Size): boolean {
  return s.w > 0 && s.h > 0 && Number.isFinite(s.w) && Number.isFinite(s.h);
}

/** The offset that centres a picture of size `content` drawn at `zoom` in `panel`. */
export function centredPan(content: Size, panel: Size, zoom: number): { x: number; y: number } {
  return {
    x: (panel.w - content.w * zoom) / 2,
    y: (panel.h - content.h * zoom) / 2,
  };
}

/**
 * The zoom and offset that fit `content` into `panel` with `margin` on each
 * side, centred. Null when either has no size yet (a hidden tab, a picture
 * not yet laid out): nothing to fit to.
 */
export function fitPlacement(content: Size, panel: Size, margin: number = FIT_MARGIN): Placement | null {
  if (!usable(content) || !usable(panel)) return null;
  const room = { w: Math.max(1, panel.w - 2 * margin), h: Math.max(1, panel.h - 2 * margin) };
  const zoom = Math.min(MAX_ZOOM, Math.max(FIT_FLOOR, Math.min(room.w / content.w, room.h / content.h)));
  return { zoom, pan: centredPan(content, panel, zoom) };
}

/**
 * Zoom to `zoom2` keeping the picture point at `anchor` (panel pixels) still:
 * the cursor for the wheel, the panel's centre for the buttons.
 */
export function zoomAbout(
  placement: Placement,
  zoom2: number,
  anchor: { x: number; y: number },
): Placement {
  const { zoom, pan } = placement;
  return {
    zoom: zoom2,
    pan: {
      x: anchor.x - ((anchor.x - pan.x) / zoom) * zoom2,
      y: anchor.y - ((anchor.y - pan.y) / zoom) * zoom2,
    },
  };
}

/**
 * The panel changed size from `before` to `after` with the view not fitted:
 * keep the picture point at the panel's centre at the centre, so a centred
 * picture stays centred.
 */
export function keepCentre(placement: Placement, before: Size, after: Size): Placement {
  return {
    zoom: placement.zoom,
    pan: {
      x: placement.pan.x + (after.w - before.w) / 2,
      y: placement.pan.y + (after.h - before.h) / 2,
    },
  };
}
