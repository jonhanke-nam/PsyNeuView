/**
 * Keeps the "Like show_graph" layout (#19) current. While that layout style is
 * picked, it asks show_graph for the arrangement of the graph on the canvas
 * whenever the graph changes (a model loads, a node is added), then lays the
 * canvas out again if the layout is automatic. A custom layout is left alone
 * then; picking "Like show_graph" in the menu, or "Reset Custom Layout",
 * applies it.
 */

import { useEffect, useMemo } from "react";
import type { Node } from "@xyflow/react";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { useModelStore, selectExecPath } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { applyLayout } from "@/utils/layout";
import { afterDrag, layoutMoveCount, movedSince } from "@/utils/layoutMoves";
import { fitShownGraph } from "@/utils/viewFit";
import {
  clearShowGraphPlacement,
  computeShowGraphPlacement,
  getShowGraphPlacement,
  graphSignature,
  placementKey,
  sizeSignature,
  type ShowGraphPlacement,
  type ShowGraphRequest,
} from "@/utils/showGraphLayout";

// Lay out the graph PsyNeuView is showing. CIMs are drawn on top of the layout
// afterwards, so show_graph leaves them out too. A nested composition folded
// to one node is drawn as one node by show_graph too; open ones as boxes.
function showGraphRequest(): ShowGraphRequest | null {
  const s = useModelStore.getState();
  const filePath = selectExecPath(s);
  const compositionName =
    s.activeComposition || s.compositionNames[s.compositionNames.length - 1] || null;
  if (!filePath || !compositionName) return null;
  const { showController, showLearning } = useGraphSettings.getState();
  const anyFolded = s.nodes.some(
    (n: Node) =>
      n.type === "mechanismNode" && (n.data as { type?: string })?.type === "Composition",
  );
  const anyOpen = s.nodes.some((n: Node) => n.type === "compositionNode");
  return {
    filePath,
    compositionName,
    options: {
      show_controller: showController,
      show_learning: showLearning,
      show_cim: false,
      show_nested: anyFolded && !anyOpen ? false : "nested",
    },
  };
}

/**
 * Lay the canvas out like show_graph, without undoing what the user did
 * since `movesBefore` (the move count when the layout was asked for).
 *
 * show_graph's answer can take a second or two (#501). Laying out redraws
 * the graph, and a redraw mid-drag rebuilds the node under the pointer, so
 * the drag was lost: the layout waits for the drag to end. Nodes the user
 * moved while it was out stay where they were put, and their arrows go back
 * to normal routing as for any node moved by hand. If something else moved
 * (an arrow reshaped), the answer is out of date for what is on screen and
 * is dropped, as a reload is (#444). So is one for a layout no longer picked.
 *
 * `fit`: frame the new layout in the view. Picking a layout fits the view for
 * the next moment and a half only (GraphCanvas's settle time), and a slower
 * answer moved the graph after that, leaving most of it off-screen (#501).
 * `askedAt`: when the layout was asked for. An answer for a graph just shown
 * (a model opened in Auto) fits the view as it lands, unless the user has
 * panned or zoomed since (utils/viewFit.ts).
 */
function relayout(
  movesBefore: number = layoutMoveCount(),
  { fit = false, askedAt }: { fit?: boolean; askedAt?: number } = {},
): void {
  afterDrag(() => {
    const { placed, other } = movedSince(movesBefore);
    const { direction, layoutStyle } = useGraphSettings.getState();
    // #913: an answer that lands after a switch to Custom leaves the custom
    // layout alone. Laid over it, the nodes the switch had placed stayed, and
    // the rest (a learned projection's diamond, which no layout saves) went to
    // show_graph's places, on Montague onto the Learning Mechanism.
    if (other || layoutStyle !== "showgraph" || !useModelStore.getState().autoLayout) return;
    const { nodes, edges, setNodes } = useModelStore.getState();
    const laid = applyLayout("showgraph", nodes, edges, { direction });
    setNodes(
      placed.size === 0
        ? laid
        : laid.map((n) => (placed.has(n.id) ? { ...n, position: { ...placed.get(n.id)! } } : n)),
    );
    if (fit) useModelStore.setState((s) => ({ graphFitSeq: s.graphFitSeq + 1 }));
    else if (askedAt !== undefined) fitShownGraph(askedAt);
  });
}

// show_graph answered, but not quite as asked (#72): say how.
function reportNote(placement: ShowGraphPlacement) {
  if (placement.note) {
    useNotificationStore.getState().addNotification("info", placement.note, { key: "showgraph-layout" });
  }
}

function reportFailure(e: unknown) {
  clearShowGraphPlacement();
  useNotificationStore.getState().addNotification(
    "warning",
    `Couldn't get show_graph's layout, so the Layered layout is shown instead: ${
      e instanceof Error ? e.message : String(e)
    }`,
    { key: "showgraph-layout" },
  );
}

/**
 * Make sure show_graph's arrangement of the graph on screen is at hand,
 * fetching it if needed (#607 B8): Rearrange from Standard waits for it rather
 * than saving the Layered stand-in. False when it couldn't be had.
 */
export async function ensureShowGraphPlacement(): Promise<boolean> {
  const req = showGraphRequest();
  if (!req) return false;
  const { nodes } = useModelStore.getState();
  const key = placementKey(nodes, req);
  try {
    if (getShowGraphPlacement()?.signature !== key) reportNote(await computeShowGraphPlacement(req, nodes));
  } catch (e) {
    reportFailure(e);
    return false;
  }
  return getShowGraphPlacement()?.signature === placementKey(useModelStore.getState().nodes, req);
}

/** Lay the canvas out like show_graph now, fetching the layout if needed. */
export async function applyShowGraphLayoutNow(): Promise<void> {
  const req = showGraphRequest();
  if (!req) return;
  const movesBefore = layoutMoveCount();
  const { nodes } = useModelStore.getState();
  try {
    if (getShowGraphPlacement()?.signature !== placementKey(nodes, req)) {
      reportNote(await computeShowGraphPlacement(req, nodes));
    }
  } catch (e) {
    reportFailure(e);
  }
  // Without a layout this is the Layered stand-in, which is what the notice
  // says is shown. The user picked it: show all of it.
  relayout(movesBefore, { fit: true });
}

export function useShowGraphLayout() {
  const layoutStyle = useGraphSettings((s) => s.layoutStyle);
  const showController = useGraphSettings((s) => s.showController);
  const showLearning = useGraphSettings((s) => s.showLearning);
  const execPath = useModelStore(selectExecPath);
  const nodes = useModelStore((s) => s.nodes);
  const signature = useMemo(() => graphSignature(nodes), [nodes]);
  const sizes = useMemo(() => sizeSignature(nodes), [nodes]);

  // A new graph (or new show_graph options): fetch its layout, and apply it if
  // the layout is automatic.
  useEffect(() => {
    if (layoutStyle !== "showgraph" || !signature) return;
    const req = showGraphRequest();
    if (!req) return;
    if (getShowGraphPlacement()?.signature === placementKey(useModelStore.getState().nodes, req)) return;
    let cancelled = false;
    const movesBefore = layoutMoveCount();
    const askedAt = Date.now();
    computeShowGraphPlacement(req, useModelStore.getState().nodes)
      .then((placement) => {
        if (cancelled) return;
        reportNote(placement);
        if (useModelStore.getState().autoLayout) relayout(movesBefore, { askedAt });
      })
      .catch((e: unknown) => {
        if (!cancelled) reportFailure(e);
      });
    return () => {
      cancelled = true;
    };
  }, [layoutStyle, execPath, signature, showController, showLearning]);

  // Boxes are measured after they first render, and grow when a node is
  // expanded: re-apply the layout already fetched so the spacing fits.
  useEffect(() => {
    if (layoutStyle !== "showgraph" || !useModelStore.getState().autoLayout) return;
    // applyLayout itself declines a layout made for a different graph.
    if (!getShowGraphPlacement()) return;
    relayout();
  }, [sizes]); // eslint-disable-line react-hooks/exhaustive-deps
}
