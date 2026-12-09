/**
 * Restart the model engine (#634): end the worker processes that build and
 * run models, start fresh ones, and build the open model again.
 *
 * A last resort, from "Restart model engine" under an error's details and in
 * the Help menu. The server already restarts it on its own when a build
 * raised outside the model's code; this is for anything that still looks
 * stuck. Unsaved edits are never discarded: the graph is rebuilt from the file
 * only when the editor has none.
 */

import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useStatusStore } from "@/stores/statusStore";
import { record } from "./activityLog";
import { rebuildGraph } from "./graphView";

export async function restartModelEngine(): Promise<boolean> {
  const { setStatus, clearStatus } = useStatusStore.getState();
  const notify = useNotificationStore.getState().addNotification;
  record("menu", "Restart model engine");
  setStatus("Restarting the model engine…");
  try {
    const resp = await fetch("/api/engine/restart", { method: "POST" });
    if (!resp.ok) {
      notify("error", `The model engine couldn't be restarted (HTTP ${resp.status})`);
      return false;
    }
  } catch (e) {
    notify("error", `The model engine couldn't be restarted: ${(e as Error).message}`);
    return false;
  } finally {
    clearStatus();
  }
  const { filePath, source, savedSource } = useModelStore.getState();
  if (filePath && source === savedSource) {
    const why = await rebuildGraph("Model engine restarted");
    notify(why ? "error" : "info", why ? `Model engine restarted, but the model didn't build: ${why}` : "Model engine restarted");
  } else {
    notify("info", "Model engine restarted");
  }
  return true;
}
