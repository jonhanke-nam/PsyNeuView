/**
 * The model's graph description, kept for each view, so folding or unfolding
 * a composition redraws the graph without loading the model again (#467).
 *
 * Folding, unfolding, insetting, entering and leaving a composition change
 * only how the model is drawn: the store builds the canvas from the backend's
 * description, reading which compositions are folded as it goes. That
 * description depends on the file and on the view (nested, flattened,
 * PyTorch), not on what is folded. So each load's description is kept here,
 * and a frame button that asks for a view already described redraws from it.
 *
 * A load in the flattened or PyTorch view also brings the nested description
 * (`nestedView`), from the same build: folding there shows the model nested.
 *
 * What is drawn must be what a load would draw. So a description is kept only
 * from a load of the file on disk (not a preview of unsaved edits), with the
 * backend's `buildFingerprint`; before one is used, the backend is asked for
 * the fingerprint now (`/api/model/redraw-check`), and a different one means
 * a load. Any load of a different file, or of the file changed, starts again.
 */

export type ViewKey = "nested" | "flat" | "pytorch";

export interface ViewFlags {
  flat: boolean;
  pytorch: boolean;
}

interface Kept {
  filePath: string;
  fingerprint: string;
  source: string;
  views: Partial<Record<ViewKey, unknown>>;
}

let kept: Kept | null = null;

export function viewKeyOf({ flat, pytorch }: ViewFlags): ViewKey {
  return pytorch ? "pytorch" : flat ? "flat" : "nested";
}

interface Described {
  compositions?: { flattened?: boolean; childCompositions?: unknown[] }[];
  error?: unknown;
  buildFingerprint?: unknown;
  nestedView?: { compositions?: unknown[]; diagnostics?: unknown } | null;
}

/**
 * Whether the description is drawn in the view it is to be kept under. The
 * store draws with the settings as they are when the answer arrives; one that
 * came back for another view (a setting changed while it was out) is not kept.
 */
function describesView(model: Described, view: ViewKey): boolean {
  const comps = model.compositions ?? [];
  const nests = comps.some((c) => (c.childCompositions ?? []).length > 0);
  const flattened = comps.some((c) => c.flattened);
  return view === "nested" ? !flattened : flattened || !nests;
}

/**
 * Keep what a load sent (call it for every load the store draws).
 *
 * `fromDisk` is false for a preview of unsaved edits: the canvas then shows a
 * model no frame button's load would build, so nothing is kept.
 */
export function rememberLoad(
  filePath: string | null,
  source: string,
  modelData: unknown,
  view: ViewFlags,
  fromDisk: boolean,
): void {
  const model = (modelData ?? {}) as Described;
  const fingerprint = typeof model.buildFingerprint === "string" ? model.buildFingerprint : null;
  if (!filePath || !fromDisk || !fingerprint || model.error) {
    kept = null;
    return;
  }
  const key = viewKeyOf(view);
  if (!describesView(model, key)) {
    kept = null;
    return;
  }
  if (!kept || kept.filePath !== filePath || kept.fingerprint !== fingerprint || kept.source !== source) {
    kept = { filePath, fingerprint, source, views: {} };
  }
  const { nestedView, ...rest } = model;
  kept.views[key] = rest;
  if (key !== "nested" && nestedView?.compositions) {
    kept.views.nested = {
      ...rest,
      compositions: nestedView.compositions,
      diagnostics: nestedView.diagnostics ?? (rest as { diagnostics?: unknown }).diagnostics,
    };
  }
}

/** Forget everything kept: the next frame button loads the model. */
export function forgetLoads(): void {
  kept = null;
}

/**
 * The description kept for this file in this view, if any, with the
 * fingerprint it must still match and the source it was built from. A copy:
 * the store may change what it is handed.
 */
export function keptLoad(
  filePath: string | null,
  view: ViewFlags,
): { modelData: unknown; fingerprint: string; source: string } | null {
  if (!kept || !filePath || kept.filePath !== filePath) return null;
  const model = kept.views[viewKeyOf(view)];
  if (!model) return null;
  return { modelData: structuredClone(model), fingerprint: kept.fingerprint, source: kept.source };
}

/** The fingerprint of the build the kept descriptions came from, if any. */
export function keptFingerprint(): string | null {
  return kept?.fingerprint ?? null;
}
