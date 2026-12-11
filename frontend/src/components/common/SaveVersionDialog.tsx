/**
 * File ▸ Save a version… (#722): keep the code in the editor as a version
 * with a name ("before adding learning"). A named version is never removed
 * automatically, and it is kept whether or not automatic versions are on:
 * the user asked for this one. It is kept by PsyNeuView, never written into
 * the project folder, and the model's file is not touched.
 *
 * Closes the shared ways (#1289): ×, Escape, a click outside, Cancel. Save
 * version is the default button, so Return in the name field saves.
 */

import { useState } from "react";

import { useCheckpointsStore } from "@/stores/checkpointsStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { createCheckpoint, editorBuilt } from "@/utils/checkpoints";
import { Button } from "./Button";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";

/** Drawn by App; renders nothing until File ▸ Save a version… opens it. */
export function SaveVersionDialog() {
  const open = useCheckpointsStore((s) => s.saveVersionOpen);
  const filePath = useModelStore((s) => s.filePath);
  if (!open || !filePath) return null;
  return <SaveVersion filePath={filePath} />;
}

function SaveVersion({ filePath }: { filePath: string }) {
  const setOpen = useCheckpointsStore((s) => s.setSaveVersionOpen);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => !busy && setOpen(false);
  useDismiss(true, close);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await createCheckpoint(filePath, useModelStore.getState().source, "named", { name: trimmed, built: editorBuilt() });
      setOpen(false);
      addNotification("success", `Saved the version "${trimmed}". File ▸ Versions… lists it.`, 5000);
    } catch (e) {
      addNotification("error", `Couldn't save the version: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid="save-version-backdrop"
      style={{
        position: "fixed", inset: 0, zIndex: 9000, display: "flex",
        alignItems: "center", justifyContent: "center", background: "var(--pnv-scrim)",
      }}
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-version-title"
        data-testid="save-version-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: "min(460px, 94%)", background: "var(--pnv-surface)", borderRadius: 8, boxShadow: "var(--pnv-shadow-dialog)", overflow: "hidden" }}
      >
        <DialogHeader title="Save a version" titleId="save-version-title" onClose={close} />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          style={{ padding: "12px 20px 16px", display: "flex", flexDirection: "column", gap: 10, fontSize: "var(--pnv-fs-13)" }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Name</span>
            <input
              data-testid="save-version-name"
              data-autofocus
              value={name}
              maxLength={120}
              placeholder="before adding learning"
              onChange={(e) => setName(e.target.value)}
              style={{ fontSize: "var(--pnv-fs-13)", padding: "4px 8px", minHeight: 28, boxSizing: "border-box" }}
            />
          </label>
          <span style={{ color: "var(--pnv-text-muted)", fontSize: "var(--pnv-fs-12)", lineHeight: 1.5 }}>
            Keeps the code in the editor as it is now, saved or not. PsyNeuView stores it, never in your project
            folder, and keeps it until you delete it. Your model's file isn't changed.
          </span>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <Button kind="secondary" disabled={busy} data-testid="save-version-cancel" data-tip="Close without saving a version" onClick={close}>
              Cancel
            </Button>
            <Button
              kind="primary"
              isDefault
              type="submit"
              disabled={busy || !name.trim()}
              data-testid="save-version-save"
              data-tip={name.trim() ? "Keep the editor's code as this version" : "Type a name first"}
            >
              Save version
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
