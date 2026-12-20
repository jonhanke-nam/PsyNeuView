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
import { modelLoadOptions } from "@/utils/showGraphLoadRequest";
import { afterEdits } from "@/utils/editQueue";
import { errorDetail } from "@/utils/errorDetail";
import { layoutMoveCount } from "@/utils/layoutMoves";
import { resolveSidecars } from "@/utils/sidecarApi";
import { userViewMoveCount } from "@/utils/viewFit";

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
 * Rebuild the graph with the display settings as they now stand: the view,
 * the folded and entered compositions, learning, the controller, the layout.
 * modelStore reads those when it builds the graph, so changing one isn't
 * enough; every display choice comes through here afterwards.
 *
 * A display choice never changes the code (#780). With unsaved code in the
 * editor the graph is built from that code, as typing builds it, and the code
 * stays unsaved. Loading the file then would put its older text back over it.
 *
 * Returns null when the graph was rebuilt, or is about to be by something
 * newer; else the reason it wasn't. Code that doesn't build keeps the graph on
 * screen, and the line above it says why.
 *
 * `step` names the History step the rebuild records, "Entered EM" for a
 * frame button (#204); without it the step is called "Model updated".
 * While an edit is out it waits its turn (editQueue.ts).
 * `yieldToMoves` drops the answer if something was moved on the canvas while
 * it was out: the Layout: Auto / Custom switch rebuilds only to pick up the
 * saved layout, and a node dragged since is already saved as that (#444).
 */
export function rebuildGraph(step?: string, opts: { yieldToMoves?: boolean } = {}): Promise<string | null> {
  return afterEdits("The view", () => rebuildGraphNow(step, opts));
}

/**
 * Lay the graph out anew with `change`, then fit the view to the result
 * (#895), as picking a layout style does.
 *
 * Switching Layout between Auto and Custom and Reset Custom Layout put every
 * node somewhere new without changing what is shown, so the canvas's own rule
 * (fit only when what is shown changes, #346) left the view where it was and
 * the new layout could land off-screen. This asks for the fit once the new
 * positions are on the canvas, never mid-rebuild (#818); the canvas then
 * treats it as a newly shown graph, so a show_graph layout landing later fits
 * too (utils/viewFit.ts).
 *
 * No fit when `change` fails (it returns the reason), or when the user moved a
 * node (#346) or panned or zoomed while it was out: the view is theirs then.
 */
export async function fitViewToNewLayout(
  change: () => Promise<string | null | void> | string | null | void,
): Promise<boolean> {
  const moves = layoutMoveCount();
  const viewMoves = userViewMoveCount();
  const failed = await change();
  if (typeof failed === "string") return false;
  if (layoutMoveCount() !== moves || userViewMoveCount() !== viewMoves) return false;
  if (useModelStore.getState().nodes.length === 0) return false;
  useModelStore.setState((s) => ({ graphFitSeq: s.graphFitSeq + 1 }));
  return true;
}

/** `rebuildGraph` for an edit or an Undo, whose turn it already is (#784). */
export async function rebuildGraphNow(
  step?: string,
  opts: { yieldToMoves?: boolean; record?: boolean } = {},
): Promise<string | null> {
  const { filePath, source, savedSource } = useModelStore.getState();
  if (!filePath) return null;
  const movesBefore = layoutMoveCount();
  const unsaved = source !== savedSource;
  const post = (url: string, body: object) =>
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const [resp, sidecars] = await Promise.all([
      unsaved
        ? post("/api/model/preview", { file_path: filePath, source, ...modelLoadOptions() })
        : post("/api/model/load", { file_path: filePath, ...modelLoadOptions() }),
      // A preview doesn't bring the saved layout with it, and the view being switched to has its own.
      unsaved ? resolveSidecars(filePath).catch(() => null) : null,
    ]);
    if (!resp.ok) return await errorDetail(resp);
    const data = await resp.json();
    const now = useModelStore.getState();
    // Another model, an edit or a save since: this answer isn't for it, and
    // each of those builds the graph itself, with the same settings.
    if (now.filePath !== filePath || now.source !== source || now.savedSource !== savedSource) return null;
    if (opts.yieldToMoves && layoutMoveCount() !== movesBefore) return null;
    if (unsaved) {
      const built = now.applyPreviewModel(data.model, data.preview_path, source, {
        step,
        layout: sidecars?.layout ?? undefined,
        record: opts.record,
      });
      return built ? null : useModelStore.getState().modelError || "the code doesn't build as it stands";
    }
    if (data.source) now.setSource(data.source);
    // The labels, bundle and sidecars too: leaving them out clears the
    // sidecar's port labels on every rebuild (#611).
    now.loadModelFromServer(data.model, data.layout, data.labels, data.bundle, data.sidecars, { step, record: opts.record });
    return null;
  } catch (e) {
    return (e as Error).message || "the server could not be reached";
  }
}
