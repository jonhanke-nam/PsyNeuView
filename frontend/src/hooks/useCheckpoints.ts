/**
 * Checkpoints while editing (#722), wired to the stores. Mounted once, by the
 * prompts it drives (VersionsPrompts).
 *
 *  - The one-time question: on the first edit to a model while checkpoints
 *    are off and the question hasn't been answered, it asks (consent before
 *    automatic behaviour, docs/design-principles.md).
 *  - The timer: the first edit after a checkpoint starts it; N minutes
 *    later, if the code changed since the last checkpoint, the editor's code
 *    is sent to be kept ("While editing"). Typing never waits for it: the
 *    request is made in the background and nothing on the page waits on it.
 *  - Leaving a model with unsaved edits (opening another, or closing the
 *    window) keeps them too, so the recovery offer has them next time.
 *  - On opening a model: whether it has unsaved edits newer than the file
 *    (the recovery offer).
 *  - A checkpoint the backend couldn't keep is reported once, without
 *    stopping anything.
 */

import { useEffect } from "react";
import { useCheckpointsStore } from "@/stores/checkpointsStore";
import { useEditLockStore } from "@/stores/editLockStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { isProtected, usePnlSourceStore } from "@/stores/pnlSourceStore";
import { createCheckpoint, editorBuilt, recoveryOffer } from "@/utils/checkpoints";

declare global {
  interface Window {
    /** e2e only: the while-editing interval in ms, instead of the setting's minutes. */
    __pnvCheckpointIntervalMs?: number;
  }
}

/** How long after a change to the code it is looked at again, to tell an edit from an open. */
const SETTLE_MS = 400;

function intervalMs(): number {
  const override = typeof window !== "undefined" ? window.__pnvCheckpointIntervalMs : undefined;
  if (typeof override === "number" && override > 0) return override;
  return useCheckpointsStore.getState().minutes * 60_000;
}

/** Whether edits here are the user's to keep: a file, editable, not a protected PsyNeuLink file. */
function editable(): boolean {
  const m = useModelStore.getState();
  if (!m.filePath) return false;
  if (useEditLockStore.getState().mode === "viewOnly") return false;
  if (isProtected(usePnlSourceStore.getState().status)) return false;
  return true;
}

let errorReported = false;

/** Report a checkpoint the backend couldn't keep, once per session. */
async function checkForError(): Promise<void> {
  if (!useCheckpointsStore.getState().enabled) return;
  try {
    const resp = await fetch("/api/settings/checkpoints");
    if (!resp.ok) return;
    const data = await resp.json();
    if (!data.error) return;
    void fetch("/api/checkpoints/error/clear", { method: "POST" });
    if (errorReported) return;
    errorReported = true;
    useNotificationStore
      .getState()
      .addNotification(
        "warning",
        `PsyNeuView couldn't keep a version of your model (${data.error}). Editing and saving work as before; your files are not affected.`,
      );
  } catch {
    // the next check will tell
  }
}

/** Offer the open model's unsaved edits back, if it has some newer than the file. */
function checkRecovery(): void {
  const path = useModelStore.getState().filePath;
  if (!path || !useCheckpointsStore.getState().enabled) return;
  void recoveryOffer(path)
    .then((checkpoint) => {
      if (checkpoint && useModelStore.getState().filePath === path) {
        useCheckpointsStore.getState().setRecovery({ filePath: path, checkpoint });
      }
    })
    .catch(() => undefined);
}

export function useCheckpoints() {
  useEffect(() => {
    void useCheckpointsStore.getState().load();
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last: { filePath: string; source: string } | null = null;

    const clear = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };

    const keep = (filePath: string, source: string, reason: "editing" | "closing") => {
      if (last && last.filePath === filePath && last.source === source) return;
      last = { filePath, source };
      void createCheckpoint(filePath, source, reason, { built: editorBuilt() })
        .catch(() => undefined)
        .then(() => checkForError());
    };

    const fire = () => {
      timer = null;
      const m = useModelStore.getState();
      if (!useCheckpointsStore.getState().enabled || !m.filePath || !editable()) return;
      // Saved since: the file has this code, and the save kept the one before.
      if (m.source === m.savedSource) return;
      keep(m.filePath, m.source, "editing");
    };

    const unsubModel = useModelStore.subscribe((s, prev) => {
      if (s.filePath !== prev.filePath) {
        clear();
        // Leaving a model with unsaved edits: keep them, so reopening it
        // offers them back.
        if (
          prev.filePath &&
          prev.source !== prev.savedSource &&
          useCheckpointsStore.getState().enabled
        ) {
          keep(prev.filePath, prev.source, "closing");
        }
        last = null;
        useCheckpointsStore.getState().setRecovery(null);
        checkRecovery();
        return;
      }
      if (s.savedSource !== prev.savedSource) void checkForError();
      // Maybe an edit: the code changed and differs from the file. Opening a
      // model also passes through this (its code arrives a moment before the
      // file's), so it is looked at again once things settle.
      if (s.source === prev.source || !s.filePath || s.source === s.savedSource) return;
      if (!settle) settle = setTimeout(onEdit, SETTLE_MS);
    });

    let settle: ReturnType<typeof setTimeout> | null = null;
    const onEdit = () => {
      settle = null;
      const m = useModelStore.getState();
      if (!m.filePath || m.source === m.savedSource || !editable()) return;
      const cp = useCheckpointsStore.getState();
      if (!cp.loaded) return;
      if (!cp.enabled) {
        if (!cp.asked && !cp.consentOpen) cp.setConsentOpen(true);
        return;
      }
      if (!timer) timer = setTimeout(fire, intervalMs());
    };

    const unsubSetting = useCheckpointsStore.subscribe((s, prev) => {
      // The settings arrived after the model opened (the first load).
      if (s.loaded && !prev.loaded) checkRecovery();
      if (s.enabled !== prev.enabled || s.minutes !== prev.minutes) {
        clear();
        if (s.enabled && s.consentOpen) s.setConsentOpen(false);
      }
    });

    // Closing the window with unsaved edits: send them on the way out. A
    // beacon is the one request a page that is going away can still make.
    const onUnload = () => {
      const m = useModelStore.getState();
      if (!useCheckpointsStore.getState().enabled || !m.filePath || m.source === m.savedSource || !editable()) return;
      try {
        const body = JSON.stringify({ file_path: m.filePath, source: m.source, reason: "closing", built: editorBuilt() });
        navigator.sendBeacon?.("/api/checkpoints", new Blob([body], { type: "application/json" }));
      } catch {
        // nothing more can be done while the page closes
      }
    };
    window.addEventListener("pagehide", onUnload);

    return () => {
      clear();
      if (settle) clearTimeout(settle);
      unsubModel();
      unsubSetting();
      window.removeEventListener("pagehide", onUnload);
    };
  }, []);
}
