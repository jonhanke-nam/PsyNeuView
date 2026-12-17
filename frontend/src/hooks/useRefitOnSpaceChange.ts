/**
 * The canvas re-fits when its space changes (#533), as the show_graph tab
 * does (#528).
 *
 * A panel opened, closed or resized, the window resized, a strip coming or
 * going above or below the canvas (the trace bar with the bottom panel
 * folded, the failed-open strip, the walkthrough bar): each changes the
 * canvas's size. Without this the graph kept its old zoom and position and
 * was squeezed into a corner or cut off by the panel.
 *
 * - The view is the app's (nobody has panned or zoomed since the last fit):
 *   it is fitted again, clear of the overlays.
 * - The view is the user's: their zoom and position are kept. Only when
 *   something they could see is now covered (off the canvas, or under an
 *   overlay) is it nudged back into view, at the same zoom, by the shortest
 *   pan (utils/canvasFreeSpace.ts, nudgeIntoView).
 *
 * It acts once the size has stopped changing for a moment, so a drag of a
 * divider re-fits when the drag pauses or ends, not on every pixel.
 *
 * #718: the open Components panel's width changed (its edge dragged, a key,
 * a double-click) never re-fits: the zoom stays as it was, and the view is
 * only nudged, as for the user's own view, if something seen is now covered.
 *
 * Each re-fit or nudge can be undone with ⌘Z, and redone (utils/viewUndo.ts):
 * it is recorded from the view before to the view after, and re-fits in
 * quick succession (a drag that pauses) merge into one.
 */

import { useEffect } from "react";
import { useReactFlow, useStoreApi, type Viewport } from "@xyflow/react";
import { FIT_MARGIN_PX, overlayBoxes } from "@/hooks/useFitGraph";
import { nudgeIntoView, visibleNodes } from "@/utils/canvasFreeSpace";
import { isViewUsers } from "@/utils/viewFit";
import { noteLayoutAction, noteModelEdited, recordRefit, registerViewport, traceChangeIsLayoutAction } from "@/utils/viewUndo";
import { useLayoutStore } from "@/stores/layoutStore";
import { usePaletteStore } from "@/stores/paletteStore";
import { useModelStore } from "@/stores/modelStore";

/** How long the size must hold still before the view follows it. */
export const SPACE_SETTLE_MS = 80;

interface Size {
  w: number;
  h: number;
}

/**
 * What a canvas store update means for the wait before the view follows a
 * change of space: `same` (the space is as it was settled), `wait` (the space
 * is still the new size already being waited on), or `restart` (it changed
 * again, so wait afresh). Only a change of size restarts the wait. A node
 * dragged, or anything else the store reports, must not: it kept a re-fit
 * waiting until the drag ended, which then moved the view under the node
 * just dropped.
 */
export function settleStep(settled: Size, pending: Size | null, size: Size): "same" | "wait" | "restart" {
  if (size.w === settled.w && size.h === settled.h) return "same";
  if (pending && size.w === pending.w && size.h === pending.h) return "wait";
  return "restart";
}

export function useRefitOnSpaceChange(fitGraph: (fitted?: () => void) => void): void {
  const store = useStoreApi();
  const { setViewport, getNodes, getNodesBounds } = useReactFlow();

  useEffect(() => {
    const now = store.getState();
    // The space and the view as they were before the change began.
    let settled = { w: now.width, h: now.height, transform: now.transform };
    let timer: ReturnType<typeof setTimeout> | null = null;
    // The new size the timer is waiting on.
    let pending: Size | null = null;
    // #718: the change of space came from the Components panel's width.
    let panelWidthChanged = false;

    const follow = () => {
      timer = null;
      pending = null;
      const s = store.getState();
      const before = settled;
      settled = { w: s.width, h: s.height, transform: s.transform };
      const keepZoom = panelWidthChanged;
      panelWidthChanged = false;
      if (s.width === 0 || s.height === 0) return;
      const viewOf = (t: [number, number, number]): Viewport => ({ x: t[0], y: t[1], zoom: t[2] });
      if (!isViewUsers() && !keepZoom) {
        const from = viewOf(s.transform);
        fitGraph(() => recordRefit(from, viewOf(store.getState().transform)));
        return;
      }
      const rects = getNodes()
        .filter((n) => !n.hidden)
        .map((n) => getNodesBounds([n]));
      const was: Viewport = { x: before.transform[0], y: before.transform[1], zoom: before.transform[2] };
      const seen = before.w > 0 && before.h > 0 ? visibleNodes(rects, was, before.w, before.h) : [];
      const cur: Viewport = { x: s.transform[0], y: s.transform[1], zoom: s.transform[2] };
      const origin = s.domNode?.getBoundingClientRect() ?? { left: 0, top: 0 };
      const next = nudgeIntoView(cur, seen, s.width, s.height, overlayBoxes(s.domNode, origin), FIT_MARGIN_PX);
      if (next !== cur) {
        void setViewport(next);
        recordRefit(cur, next);
      }
    };

    const unsubscribe = store.subscribe((s) => {
      const size = { w: s.width, h: s.height };
      const step = settleStep(settled, pending, size);
      if (step === "same") {
        // Same space: keep up with the user's pans and zooms.
        if (!timer) settled.transform = s.transform;
        return;
      }
      if (step === "wait") return;
      pending = size;
      if (timer) clearTimeout(timer);
      timer = setTimeout(follow, SPACE_SETTLE_MS);
    });
    // The layout actions whose re-fits Undo can take back (utils/viewUndo.ts):
    // a panel shown, hidden, resized or docked; the Components panel opened
    // or folded; the window resized; a trace starting. Re-fits that follow an
    // edit are not (a trace going away as results go stale, a notice coming
    // and going above the canvas, a preview landing): ⌘Z then goes to the edit.
    const offLayout = useLayoutStore.subscribe(() => noteLayoutAction());
    const offPalette = usePaletteStore.subscribe((p, q) => {
      if (p.isOpen !== q.isOpen) noteLayoutAction();
      // Only the open panel's width moves the canvas; the strip's is its own.
      if (p.panelWidth !== q.panelWidth && p.isOpen) {
        panelWidthChanged = true;
        noteLayoutAction();
      }
    });
    const offTrace = useModelStore.subscribe((m, n) => {
      if (m.source !== n.source) noteModelEdited();
      if (traceChangeIsLayoutAction(n.executionTrace.length > 0, m.executionTrace.length > 0)) noteLayoutAction();
    });
    const onWindowResize = () => noteLayoutAction();
    window.addEventListener("resize", onWindowResize);

    // Undo and Redo of a re-fit read and set the view through this.
    const unregister = registerViewport(
      () => {
        const t = store.getState().transform;
        return { x: t[0], y: t[1], zoom: t[2] };
      },
      (v) => void setViewport(v),
    );
    return () => {
      unsubscribe();
      offLayout();
      offPalette();
      offTrace();
      window.removeEventListener("resize", onWindowResize);
      unregister();
      if (timer) clearTimeout(timer);
    };
  }, [store, fitGraph, setViewport, getNodes, getNodesBounds]);
}
