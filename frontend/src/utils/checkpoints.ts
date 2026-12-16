/**
 * Checkpoints (#722): the page's side. Asking the backend for a checkpoint
 * of the editor's code, reading them back, and Restore.
 *
 * The backend keeps the file's previous content itself before any write
 * replaces it. What only the page has is the editor's code, so these are the
 * moments it is sent: while editing (hooks/useCheckpoints.ts), Save a
 * version…, and just before the editor's code is replaced — Restore,
 * reloading a file that changed on disk, Revert to a save.
 */

import { useCheckpointsStore, type Checkpoint, type CheckpointReason } from "@/stores/checkpointsStore";
import { useModelStore } from "@/stores/modelStore";
import { record } from "@/utils/activityLog";
import { afterEdits } from "@/utils/editQueue";
import { recordAction } from "@/utils/history";
import { formatAgo } from "@/utils/autosave";
import { recordPendingCodeEdit } from "@/hooks/useUndoRedo";
import { reloadSidecars, restoreSidecars } from "@/utils/checkpointSidecars";

/** Whether the code in the editor last built: true, false, or not known. */
export function editorBuilt(): boolean | null {
  const m = useModelStore.getState();
  if (m.lastGoodSource === m.source && !m.modelError) return true;
  if (m.modelError) return false;
  return null;
}

async function json(resp: Response) {
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(typeof data?.detail === "string" ? data.detail : resp.statusText);
  return data;
}

/**
 * Keep `source` as a checkpoint of the model at `filePath`. The backend
 * keeps nothing while checkpoints are off (a named version excepted) and
 * nothing when the code is the same as the newest checkpoint's.
 */
export async function createCheckpoint(
  filePath: string,
  source: string,
  reason: CheckpointReason,
  opts: { name?: string; built?: boolean | null } = {},
): Promise<Checkpoint | null> {
  const data = await json(
    await fetch("/api/checkpoints", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_path: filePath, source, reason, name: opts.name ?? null, built: opts.built ?? null }),
    }),
  );
  if (data.created) useCheckpointsStore.getState().bump();
  return data.checkpoint ?? null;
}

/**
 * Keep the editor's code before something replaces it. Does nothing while
 * checkpoints are off or with no file. Never throws: a checkpoint that can't
 * be kept must not stop what the user asked for (the error is reported once
 * by useCheckpoints).
 */
export async function checkpointEditor(reason: CheckpointReason): Promise<void> {
  if (!useCheckpointsStore.getState().enabled) return;
  const { filePath, source } = useModelStore.getState();
  if (!filePath || !source) return;
  try {
    await createCheckpoint(filePath, source, reason, { built: editorBuilt() });
  } catch {
    // reported by useCheckpoints' error check
  }
}

export async function listCheckpoints(filePath: string): Promise<{ checkpoints: Checkpoint[]; bytes: number; folder: string }> {
  return json(await fetch(`/api/checkpoints?file_path=${encodeURIComponent(filePath)}`));
}

export async function getCheckpoint(filePath: string, id: string): Promise<Checkpoint & { source: string }> {
  return json(
    await fetch(`/api/checkpoints/item?file_path=${encodeURIComponent(filePath)}&id=${encodeURIComponent(id)}`),
  );
}

async function post(path: string, body: object) {
  return json(
    await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  );
}

export async function renameCheckpoint(filePath: string, id: string, name: string | null): Promise<Checkpoint> {
  const out = await post("/api/checkpoints/rename", { file_path: filePath, id, name });
  useCheckpointsStore.getState().bump();
  return out;
}

export async function deleteCheckpoint(filePath: string, id: string): Promise<void> {
  await post("/api/checkpoints/delete", { file_path: filePath, id });
  useCheckpointsStore.getState().bump();
}

export async function deleteAllCheckpoints(filePath: string): Promise<number> {
  const out = await post("/api/checkpoints/delete-all", { file_path: filePath });
  useCheckpointsStore.getState().bump();
  return out.deleted ?? 0;
}

/** Write a version beside the model with its layout and element names (and weights, if asked). */
export async function openCheckpointAsCopy(filePath: string, id: string, weights = false): Promise<string> {
  return (await post("/api/checkpoints/open-copy", { file_path: filePath, id, weights })).file_path;
}

export async function recoveryOffer(filePath: string): Promise<Checkpoint | null> {
  return (await json(await fetch(`/api/checkpoints/recovery?file_path=${encodeURIComponent(filePath)}`))).checkpoint;
}

export async function declineRecovery(filePath: string, id: string): Promise<void> {
  await post("/api/checkpoints/recovery/decline", { file_path: filePath, id });
}

/** "3:42 PM" today; "Dec 9, 3:42 PM" another day. */
export function checkpointTime(atSeconds: number, now = Date.now()): string {
  const d = new Date(atSeconds * 1000);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (new Date(now).toDateString() === d.toDateString()) return time;
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day}, ${time}`;
}

/** "3:42 PM, 12 min ago". */
export function checkpointWhen(atSeconds: number, now = Date.now()): string {
  const ms = now - atSeconds * 1000;
  // Past a day the date says it; "26 h ago" adds nothing.
  if (ms >= 24 * 3600 * 1000) return checkpointTime(atSeconds, now);
  return `${checkpointTime(atSeconds, now)}, ${formatAgo(ms)}`;
}

/** "+12 −3", or "no change". */
export function changeLabel(c: Checkpoint): string | null {
  // The oldest kept has nothing before it to compare with.
  if (!c.change || c.change.first) return null;
  const { added, removed } = c.change;
  if (!added && !removed) return "no change";
  return [added ? `+${added}` : null, removed ? `−${removed}` : null].filter(Boolean).join(" ");
}

/**
 * Restore: put a version's code in the editor, and its layout and element
 * names beside the model (#722; its trained weights too when `weights`).
 * What the editor and the files had is kept first, as a checkpoint and as a
 * step in History, so one ⌘Z brings back the code and the layout together.
 * The code is written only by Save (or autosave, when it is on); the
 * sidecars are written now, as a moved node's layout is.
 */
export function restoreCheckpoint(
  filePath: string,
  checkpoint: Checkpoint,
  opts: { weights?: boolean } = {},
): Promise<boolean> {
  return afterEdits("Restoring the version", () => restoreNow(filePath, checkpoint, opts));
}

async function restoreNow(filePath: string, checkpoint: Checkpoint, opts: { weights?: boolean }): Promise<boolean> {
  const store = useModelStore.getState();
  if (store.filePath !== filePath) return false;
  const { source } = await getCheckpoint(filePath, checkpoint.id);
  await checkpointEditor("restore");
  if (useModelStore.getState().filePath !== filePath) return false;
  // What the editor holds becomes a step, if History doesn't have it yet.
  recordPendingCodeEdit();
  const files = checkpoint.extras.length ? await restoreSidecars(filePath, checkpoint.id, !!opts.weights) : null;
  useModelStore.getState().setSource(source);
  if (files && (files.written.length || files.removed.length)) await reloadSidecars(filePath, { positions: true });
  recordAction(`Restored the version from ${checkpointTime(checkpoint.at)}`, {
    ...(files ? { sidecarStash: { filePath, undo: files.undo, redo: files.redo } } : {}),
  });
  record("model", `Restored a version of ${filePath}`, {
    path: filePath,
    reason: checkpoint.reason,
    sidecars: files?.written.length ?? 0,
  });
  return true;
}

/** Which kinds of sidecar a version kept, by file name. */
export function keptSidecars(c: Pick<Checkpoint, "extras">): { layout: boolean; names: boolean; weights: boolean } {
  const has = (...suffixes: string[]) => c.extras.some((f) => suffixes.some((x) => f.endsWith(x)));
  return {
    layout: has(".pnlview.json"),
    names: has(".elements.yaml", ".labels.yaml"),
    weights: has(".weights.yaml", ".weights.npz"),
  };
}
