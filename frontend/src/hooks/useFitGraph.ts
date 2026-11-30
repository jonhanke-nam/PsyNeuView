/**
 * Fit the whole drawn graph in view (#52): the nodes, and the courses of
 * edges drawn along show_graph's curves (#23), which can swing well outside
 * the nodes (EGO's STATE → LOSS runs round the left of the graph). React
 * Flow's own fitView frames the nodes only, so those curves were cut off.
 *
 * The graph fills the canvas (#54): it is scaled until it meets the canvas,
 * less a small even margin, in whichever direction limits it, and centred.
 * The margin is a fixed few pixels, not a share of the canvas — React Flow's
 * fractional padding (we used 20%) took a fifth of each axis, so a wide graph
 * got only ~83% of the width. For a wide graph the space above and below is
 * just what its shape leaves over.
 *
 * Everything drawn counts, not only nodes and show_graph's courses (#507): a
 * self-loop's arc bulges out past its node, and an edge's label can sit past
 * both ends. So the bounds take in what the canvas actually drew — each
 * edge's path and label — measured on screen and read back in graph units.
 */

import { useCallback } from "react";
import { useReactFlow, useStoreApi, type Rect, type Viewport } from "@xyflow/react";
import { useShowGraphCurves, type Point } from "@/stores/showGraphCurvesStore";

/** The margin Fit leaves on every side, in screen pixels. */
export const FIT_MARGIN_PX = 24;

/** `rect` grown to take in every point. */
export function boundsWithPoints(rect: Rect, points: Point[]): Rect {
  if (points.length === 0) return rect;
  let x0 = rect.x;
  let y0 = rect.y;
  let x1 = rect.x + rect.width;
  let y1 = rect.y + rect.height;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * The viewport that shows `bounds` as large as fits a `width` × `height`
 * canvas with `margin` px on every side, centred both ways. The margin
 * shrinks on a canvas too small for it (never more than a tenth of a side);
 * the zoom is held within [minZoom, maxZoom].
 */
export function fitViewport(
  bounds: Rect,
  width: number,
  height: number,
  { margin = FIT_MARGIN_PX, minZoom = 0, maxZoom = Infinity }: { margin?: number; minZoom?: number; maxZoom?: number } = {},
): Viewport {
  const mx = Math.min(margin, width * 0.1);
  const my = Math.min(margin, height * 0.1);
  const zx = bounds.width > 0 ? (width - 2 * mx) / bounds.width : Infinity;
  const zy = bounds.height > 0 ? (height - 2 * my) / bounds.height : Infinity;
  let zoom = Math.min(zx, zy);
  if (!Number.isFinite(zoom)) zoom = 1;
  zoom = Math.min(Math.max(zoom, minZoom), maxZoom);
  return {
    x: width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: height / 2 - (bounds.y + bounds.height / 2) * zoom,
    zoom,
  };
}

/** `a` grown to take in `b`. */
export function unionRect(a: Rect, b: Rect | null): Rect {
  if (!b) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.width, b.x + b.width);
  const y1 = Math.max(a.y + a.height, b.y + b.height);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** What the canvas draws outside node boxes: edge paths and edge labels. */
const DRAWN_SELECTOR = [
  ".react-flow__edge path",
  ".react-flow__edge text",
  ".react-flow__edgelabel-renderer > *",
].join(", ");

/**
 * The box, in graph units, around everything drawn in `domNode` that
 * `DRAWN_SELECTOR` picks out, or null if nothing is drawn. `transform` is the
 * viewport's [x, y, zoom]; `origin` the canvas's top left on screen.
 */
export function drawnBounds(
  domNode: ParentNode | null | undefined,
  transform: [number, number, number],
  origin: { left: number; top: number },
): Rect | null {
  if (!domNode) return null;
  const [tx, ty, zoom] = transform;
  if (!zoom) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const el of domNode.querySelectorAll(DRAWN_SELECTOR)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    x0 = Math.min(x0, r.left);
    y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right);
    y1 = Math.max(y1, r.bottom);
  }
  if (!Number.isFinite(x0)) return null;
  const toX = (sx: number) => (sx - origin.left - tx) / zoom;
  const toY = (sy: number) => (sy - origin.top - ty) / zoom;
  return { x: toX(x0), y: toY(y0), width: (x1 - x0) / zoom, height: (y1 - y0) / zoom };
}

export function useFitGraph(): () => void {
  const { setViewport, getNodes, getNodesBounds } = useReactFlow();
  const store = useStoreApi();
  return useCallback(() => {
    const nodes = getNodes();
    const { width, height, minZoom, maxZoom, domNode, transform } = store.getState();
    if (nodes.length === 0 || width === 0 || height === 0) return;
    const curves = Object.values(useShowGraphCurves.getState().curves);
    const origin = domNode?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const bounds = unionRect(
      boundsWithPoints(getNodesBounds(nodes), curves.flatMap((c) => c.points)),
      drawnBounds(domNode, transform, origin),
    );
    void setViewport(fitViewport(bounds, width, height, { minZoom, maxZoom }));
  }, [setViewport, getNodes, getNodesBounds, store]);
}
