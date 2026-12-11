/**
 * A version's sidecars (#722): Restore puts back the layout and element
 * names (and trained weights when asked) with the code, and Undo or Redo
 * of the Restore puts back the files as they were before or after.
 *
 * Kept apart from utils/checkpoints.ts so undo (hooks/useUndoRedo.ts) can
 * use it without importing the Restore code that imports undo.
 */

import { useModelStore } from "@/stores/modelStore";
import type { ModelLabels } from "@/utils/labels";
import { resolveSidecars } from "@/utils/sidecarApi";

export interface RestoredSidecars {
  undo: string;
  redo: string;
  written: string[];
  removed: string[];
}

async function post(body: object): Promise<RestoredSidecars> {
  const resp = await fetch("/api/checkpoints/restore-sidecars", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(typeof data?.detail === "string" ? data.detail : resp.statusText);
  return data;
}

/** Put a version's layout and element names (and weights, if asked) back beside the model. */
export function restoreSidecars(filePath: string, id: string, weights: boolean): Promise<RestoredSidecars> {
  return post({ file_path: filePath, id, weights });
}

/** Put back a stash a Restore returned (its Undo or Redo). Never throws. */
export async function putBackSidecars(filePath: string, stash: string): Promise<void> {
  try {
    await post({ file_path: filePath, stash });
  } catch {
    // The stash may be gone (pruned past 20); the code is undone either way.
  }
}

/**
 * Read the model's sidecars again and show them: the element names, and,
 * unless the caller sets the positions itself, the layout's positions.
 */
export async function reloadSidecars(filePath: string, opts: { positions: boolean }): Promise<void> {
  try {
    const resolved = await resolveSidecars(filePath);
    const store = useModelStore.getState();
    if (store.filePath !== filePath) return;
    const pos = resolved.layout?.positions;
    if (opts.positions && pos) store.applyLayoutPositions(pos);
    store.setModelLabels((resolved.labels as ModelLabels | null) ?? null);
    await store.refreshSidecars();
  } catch {
    // shown as they were; the next open reads them
  }
}
