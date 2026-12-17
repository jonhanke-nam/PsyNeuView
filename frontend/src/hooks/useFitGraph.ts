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
 *
 * A rebuilt graph's nodes have no size until they are drawn and measured, a
 * moment later (200 ms on a slow computer). Fitted then, each counts as a
 * point, and the view was left centred on the nodes' corners (#818). So Fit
 * waits for their sizes.
 */

import { useCallback, useEffect, useRef } from "react";
import { useReactFlow, useStoreApi, type Rect, type Viewport } from "@xyflow/react";
import { useShowGraphCurves, type Point } from "@/stores/showGraphCurvesStore";
import { fitAvoidingOverlays, fitInBox, type Box } from "@/utils/canvasFreeSpace";
import { isViewUsers, noteViewFitted } from "@/utils/viewFit";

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
  return fitInBox(bounds, { x0: 0, y0: 0, x1: width, y1: height }, { margin, minZoom, maxZoom });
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

/**
 * What is drawn over the canvas and must not cover the graph (#533): the zoom
 * controls, and whatever is marked `data-pnv-canvas-overlay` (the Legend, the
 * focus breadcrumb, the validation strip).
 */
export const CANVAS_OVERLAY_SELECTOR = ".react-flow__controls, [data-pnv-canvas-overlay]";

/** The canvas's overlays as boxes from the canvas's top left (`origin`). */
export function overlayBoxes(domNode: Element | null | undefined, origin: { left: number; top: number }): Box[] {
  const scope = domNode?.parentElement;
  if (!scope) return [];
  const out: Box[] = [];
  for (const el of scope.querySelectorAll(CANVAS_OVERLAY_SELECTOR)) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    out.push({ x0: r.left - origin.left, y0: r.top - origin.top, x1: r.right - origin.left, y1: r.bottom - origin.top });
  }
  return out;
}

/** Frames Fit waits for the nodes' sizes, some seconds, before it goes by the ones it has. */
const MAX_FRAMES = 300;

/**
 * Run `fit` once `measured`, now if it already is: looked at on each frame,
 * given up when `wanted` is no longer true. Returns the way to stop it.
 */
export function whenMeasured(
  measured: () => boolean,
  fit: () => void,
  wanted: () => boolean = () => true,
  nextFrame: (f: () => void) => number = requestAnimationFrame,
  cancel: (id: number) => void = cancelAnimationFrame,
): () => void {
  let frame: number | null = null;
  let left = MAX_FRAMES;
  const look = () => {
    frame = null;
    if (!wanted()) return;
    if (measured() || left-- <= 0) fit();
    else frame = nextFrame(look);
  };
  look();
  return () => {
    if (frame !== null) cancel(frame);
  };
}

/** Fit the graph; `fitted` runs once the view is set, which is later when the graph has just been rebuilt. */
export function useFitGraph(): (fitted?: () => void) => void {
  const { setViewport, getNodes, getNodesBounds } = useReactFlow();
  const store = useStoreApi();
  const stop = useRef<() => void>(() => undefined);
  useEffect(() => () => stop.current(), []);
  const fitNow = useCallback(() => {
    const nodes = getNodes();
    const { width, height, minZoom, maxZoom, domNode, transform } = store.getState();
    if (nodes.length === 0 || width === 0 || height === 0) return;
    const curves = Object.values(useShowGraphCurves.getState().curves);
    const origin = domNode?.getBoundingClientRect() ?? { left: 0, top: 0 };
    const bounds = unionRect(
      boundsWithPoints(getNodesBounds(nodes), curves.flatMap((c) => c.points)),
      drawnBounds(domNode, transform, origin),
    );
    // #533: inside the space the overlays leave free, when they would cover a node.
    const nodeRects = nodes.filter((n) => !n.hidden).map((n) => getNodesBounds([n]));
    void setViewport(
      fitAvoidingOverlays(bounds, nodeRects, width, height, overlayBoxes(domNode, origin), {
        margin: FIT_MARGIN_PX,
        minZoom,
        maxZoom,
      }),
    );
  }, [setViewport, getNodes, getNodesBounds, store]);
  return useCallback((fitted) => {
    stop.current();
    const { width, height } = store.getState();
    if (getNodes().length === 0 || width === 0 || height === 0) return;
    // A fitted view is the app's again: a change of space re-fits it (#533).
    noteViewFitted();
    stop.current = whenMeasured(
      () => [...store.getState().nodeLookup.values()].every((n) => n.hidden || n.measured.width || n.width),
      () => {
        fitNow();
        fitted?.();
      },
      // Panned or zoomed while it waited: the view is the user's.
      () => !isViewUsers(),
    );
  }, [fitNow, getNodes, store]);
}
