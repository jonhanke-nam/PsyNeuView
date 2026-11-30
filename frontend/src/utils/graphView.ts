/**
 * The view the graph is built in, as one value (#194).
 *
 * Which of the three views is showing (nested, flattened, PyTorch), which
 * composition has been entered, which are folded and which are insets. The
 * frame buttons change it and rebuild the graph; a rebuild that fails puts it
 * back; and a History step records it, so that undoing a frame button returns
 * to the view the step was made in, not just its nodes.
 */

import { useModelStore } from "@/stores/modelStore";
import { useGraphSettings } from "@/stores/graphSettingsStore";
import { showGraphLoadRequest } from "@/utils/showGraphLoadRequest";
import { errorDetail } from "@/utils/errorDetail";
import { keptLoad } from "@/utils/foldCache";

// Which of the three graph views is showing (#717): a frame button's reload
// has to carry the same flags as any other reload, or the canvas silently
// changes view (#194).
export interface ViewFlags {
  flat: boolean;
  pytorch: boolean;
}

/** Everything that decides how the open model is drawn. */
export interface GraphView extends ViewFlags {
  collapsed: string[];
  inset: string[];
  focused: string | null;
  viewBeforeEntering: ViewFlags | null;
}

// The view (flattened or PyTorch) that was showing when a composition was
// entered, so leaving it returns there. Entering shows the composition on its
// own in the nested view (the flattened views have no such thing as a single
// composition), and the view menu says so while it lasts.
let viewBeforeEntering: ViewFlags | null = null;

export function getViewBeforeEntering(): ViewFlags | null {
  return viewBeforeEntering;
}

export function setViewBeforeEntering(view: ViewFlags | null): void {
  viewBeforeEntering = view;
}

/** The view as it stands now. */
export function captureView(): GraphView {
  const gs = useGraphSettings.getState();
  return {
    flat: gs.flat,
    pytorch: gs.pytorch,
    collapsed: [...gs.collapsedCompositions].sort(),
    inset: [...gs.insetCompositions].sort(),
    focused: useModelStore.getState().focusedComposition,
    viewBeforeEntering,
  };
}

/** Put the settings back to `view`. The graph is not rebuilt here. */
export function applyView(view: GraphView): void {
  useGraphSettings.setState({
    flat: view.flat,
    pytorch: view.pytorch,
    collapsedCompositions: new Set(view.collapsed),
    insetCompositions: new Set(view.inset),
  });
  useModelStore.getState().setFocusedComposition(view.focused);
  viewBeforeEntering = view.viewBeforeEntering;
}

function sameNames(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two views draw the model the same way. */
export function sameView(a: GraphView, b: GraphView): boolean {
  return (
    a.flat === b.flat &&
    a.pytorch === b.pytorch &&
    a.focused === b.focused &&
    sameNames(a.collapsed, b.collapsed) &&
    sameNames(a.inset, b.inset)
  );
}

/**
 * Redraw the graph from the description kept for this view (#467), without
 * loading the model. True when it was redrawn; false when a load is needed:
 * nothing is kept for this view, the editor holds unsaved text, or the file
 * (or anything else the description depends on) has changed since.
 */
async function redrawFromKept(step?: string): Promise<boolean> {
  const store = useModelStore.getState();
  const { filePath, source, savedSource, previewPath } = store;
  if (!filePath || previewPath || source !== savedSource) return false;
  const gs = useGraphSettings.getState();
  const kept = keptLoad(filePath, { flat: gs.flat, pytorch: gs.pytorch });
  if (!kept || kept.source !== source) return false;
  // The layout, labels and sidecars are read fresh, as a load reads them,
  // so positions saved since the load are drawn where they were saved.
  let check: { fingerprint: string | null; layout?: unknown; labels?: unknown; bundle?: unknown; sidecars?: unknown };
  try {
    const resp = await fetch("/api/model/redraw-check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: filePath }),
    });
    if (!resp.ok) return false;
    check = await resp.json();
  } catch {
    return false;
  }
  if (check.fingerprint !== kept.fingerprint) return false;
  // Another model opened, or the code changed, while the check was out.
  const now = useModelStore.getState();
  if (now.filePath !== filePath || now.source !== source) return false;
  now.loadModelFromServer(
    kept.modelData,
    check.layout,
    check.labels as Parameters<typeof now.loadModelFromServer>[2],
    check.bundle as Parameters<typeof now.loadModelFromServer>[3],
    check.sidecars as Parameters<typeof now.loadModelFromServer>[4],
    { step },
  );
  return true;
}

// Rebuild the graph from the open file with the view settings as they now
// stand. modelStore reads collapsedCompositions, insetCompositions and
// focusedComposition at dispatch time, so flipping them isn't enough — the
// graph has to be rebuilt. The description a load sent for this view is kept
// (utils/foldCache.ts), so a fold redraws from it in milliseconds; only when
// none is kept, or the file has changed, is the model loaded again (#467).
// Returns null when the graph was rebuilt, else the reason it wasn't.
//
// `step` names the History step the rebuild records, "Entered EM" for a
// frame button (#204); without it the step is called "Model updated".
export async function rebuildGraph(step?: string): Promise<string | null> {
  const { filePath, setSource, loadModelFromServer } = useModelStore.getState();
  if (!filePath) return null;
  if (await redrawFromKept(step)) return null;
  const gs = useGraphSettings.getState();
  try {
    const resp = await fetch("/api/model/load", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        file_path: filePath,
        flat: gs.flat,
        pytorch: gs.pytorch,
        ...showGraphLoadRequest(),
      }),
    });
    if (!resp.ok) return await errorDetail(resp);
    const data = await resp.json();
    setSource(data.source);
    // The labels, bundle and sidecars too: leaving them out clears the
    // sidecar's port labels on every rebuild (#611).
    loadModelFromServer(data.model, data.layout, data.labels, data.bundle, data.sidecars, { step });
    return null;
  } catch (e) {
    return (e as Error).message || "the server could not be reached";
  }
}
