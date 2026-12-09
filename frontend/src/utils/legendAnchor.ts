/**
 * Where the graph view's Legend sits (#593): one anchor, shared by the
 * folded Legend button and the open panel.
 *
 * The anchor is a corner of the graph area and an offset from it: how far the
 * Legend's nearest edges are from that corner's two sides. The button and the
 * panel both hang from it, so the panel opens where its button is and grows
 * away from the corner (top-right grows down and to the left).
 *
 * The area changes size (a panel opened or resized, the window resized, the
 * Inspector docked right): the Legend keeps its corner and its offset, cut
 * down only as far as needed to stay wholly inside the area (`clampOffset`).
 * The stored anchor is never changed by that, so it goes back to its place
 * when the room comes back. When the area is smaller than the Legend itself
 * it can't fit at all, and folds to its button (`fitsIn`).
 *
 * The zoom and fit controls sit in the bottom-left. A Legend over them takes
 * every click meant for them (#55), so in that corner it sits beside them,
 * past their right edge (`cornerFloor`).
 *
 * Dragged and dropped, it snaps to the corner nearest its middle, keeping its
 * offset from that corner (`snapToCorner`). From the keyboard, the arrow keys
 * send it to the next corner that way (`cornerToward`).
 *
 * All sizes are in px on screen.
 */

export type Corner = "tl" | "tr" | "bl" | "br";

export interface LegendAnchor {
  corner: Corner;
  /** From the corner's left or right side, whichever it is. */
  dx: number;
  /** From the corner's top or bottom side, whichever it is. */
  dy: number;
}

export interface Size {
  w: number;
  h: number;
}

/** The top-left corner, 12 px in: where the Legend button has always been. */
export const DEFAULT_LEGEND_ANCHOR: LegendAnchor = { corner: "tl", dx: 12, dy: 12 };

export const CORNERS: Corner[] = ["tl", "tr", "bl", "br"];

export function isCorner(v: unknown): v is Corner {
  return v === "tl" || v === "tr" || v === "bl" || v === "br";
}

/** A stored anchor, or null when it isn't one. */
export function parseAnchor(v: unknown): LegendAnchor | null {
  if (!v || typeof v !== "object") return null;
  const a = v as Record<string, unknown>;
  if (!isCorner(a.corner)) return null;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
  if (!ok(a.dx) || !ok(a.dy)) return null;
  return { corner: a.corner, dx: a.dx, dy: a.dy };
}

/** Whether something of `size` fits wholly inside `area`. */
export function fitsIn(size: Size, area: Size): boolean {
  return size.w <= area.w && size.h <= area.h;
}

/** The least offset a corner allows; 0 both ways except beside the controls. */
export interface Floor {
  dx: number;
  dy: number;
}

const NO_FLOOR: Floor = { dx: 0, dy: 0 };

/** The gap, in px, between the Legend and the zoom controls beside it. */
export const CONTROLS_GAP_PX = 8;

/**
 * The least offset in `corner`, given the zoom and fit controls' box
 * (`controls`, from the area's top left, or null when there are none): in the
 * bottom-left, the Legend keeps past their right edge so it never covers them
 * (#55). Every other corner: none.
 */
export function cornerFloor(corner: Corner, controls: { x0: number; y0: number; x1: number; y1: number } | null): Floor {
  if (corner !== "bl" || !controls) return NO_FLOOR;
  return { dx: Math.max(0, Math.ceil(controls.x1) + CONTROLS_GAP_PX), dy: 0 };
}

/**
 * The offset to draw at: the anchor's own (at least `floor`), cut down only
 * as far as keeps something of `size` wholly inside `area`. Staying on screen
 * wins over the floor. Never below 0: when it can't fit, it sits against the
 * corner (and the caller folds it, `fitsIn`).
 */
export function clampOffset(anchor: LegendAnchor, size: Size, area: Size, floor: Floor = NO_FLOOR): { dx: number; dy: number } {
  const room = (a: number, s: number) => Math.max(0, a - s);
  return {
    dx: Math.min(Math.max(0, floor.dx, anchor.dx), room(area.w, size.w)),
    dy: Math.min(Math.max(0, floor.dy, anchor.dy), room(area.h, size.h)),
  };
}

/**
 * The box (from the area's top left) that something of `size` takes at
 * `anchor`, clamped into `area`.
 */
export function placedBox(
  anchor: LegendAnchor,
  size: Size,
  area: Size,
  floor: Floor = NO_FLOOR,
): { x0: number; y0: number; x1: number; y1: number } {
  const { dx, dy } = clampOffset(anchor, size, area, floor);
  const x0 = anchor.corner.endsWith("l") ? dx : area.w - dx - size.w;
  const y0 = anchor.corner.startsWith("t") ? dy : area.h - dy - size.h;
  return { x0, y0, x1: x0 + size.w, y1: y0 + size.h };
}

/**
 * Where a Legend dropped at `box` (from the area's top left) is anchored: the
 * corner nearest its middle, with its offset from that corner's two sides,
 * clamped inside the area.
 */
export function snapToCorner(box: { x0: number; y0: number; x1: number; y1: number }, area: Size): LegendAnchor {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  // Inside the area first: a drag can carry it past an edge.
  const x0 = Math.min(Math.max(0, box.x0), Math.max(0, area.w - w));
  const y0 = Math.min(Math.max(0, box.y0), Math.max(0, area.h - h));
  const left = x0 + w / 2 <= area.w / 2;
  const top = y0 + h / 2 <= area.h / 2;
  return {
    corner: `${top ? "t" : "b"}${left ? "l" : "r"}` as Corner,
    dx: Math.round(left ? x0 : Math.max(0, area.w - (x0 + w))),
    dy: Math.round(top ? y0 : Math.max(0, area.h - (y0 + h))),
  };
}

/**
 * The corner an arrow key sends the Legend to: the one on that side, the
 * other half of the corner kept. Its offset goes with it. Null for any other
 * key, or when it is already on that side.
 */
export function cornerToward(corner: Corner, key: string): Corner | null {
  const v = corner[0] as "t" | "b";
  const h = corner[1] as "l" | "r";
  let next: Corner;
  if (key === "ArrowLeft") next = `${v}l`;
  else if (key === "ArrowRight") next = `${v}r`;
  else if (key === "ArrowUp") next = `t${h}`;
  else if (key === "ArrowDown") next = `b${h}`;
  else return null;
  return next === corner ? null : next;
}

/** How far the pointer must move, in px, before a press on the header is a drag. */
export const DRAG_THRESHOLD_PX = 4;

/** Whether a pointer moved by (dx, dy) since its press has become a drag. */
export function passedThreshold(dx: number, dy: number, threshold = DRAG_THRESHOLD_PX): boolean {
  return Math.hypot(dx, dy) >= threshold;
}
