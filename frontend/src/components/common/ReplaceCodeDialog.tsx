/**
 * Asked before something replaces the whole of the model's code while some of
 * it isn't saved (#795): Revert to Original, and Undo of the conversion of
 * `import *`. Both used to take the typed code without a word. With nothing
 * unsaved there is nothing to ask. Then utils/modelEdit.ts's `replaceCode`
 * keeps the typed code as a step in History, which is what this says.
 */

import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { useModelStore } from "@/stores/modelStore";
import { Button } from "./Button";
import { DialogHeader } from "./dialog/DialogHeader";
import { useDismiss } from "./dialog/useDismiss";

/** Whether the editor holds code that isn't in the file. */
export function hasUnsavedCode(): boolean {
  const { source, savedSource } = useModelStore.getState();
  return source !== savedSource;
}

export function ReplaceCodeDialog({
  title,
  becomes,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string;
  /** What the code becomes: "the original, from before the conversion". */
  becomes: string;
  confirm: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  useDismiss(true, onClose);
  return (
    <div
      style={{
        position: "fixed", inset: 0, bottom: DIALOG_SCRIM_BOTTOM, background: "var(--pnv-scrim)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10000,
      }}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="replace-code-title"
        data-testid="replace-code-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)", borderRadius: 12, display: "flex", flexDirection: "column", overflow: "hidden",
          maxWidth: 440, width: "90%", boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title={title} titleId="replace-code-title" onClose={onClose} />
        <div style={{ padding: "14px 28px 24px" }}>
          <div style={{ fontSize: "var(--pnv-fs-13)", color: "var(--pnv-text-secondary)", lineHeight: 1.6, marginBottom: 16 }}>
            <strong>You have changes that aren't saved.</strong> The editor and the file will both hold {becomes}, without them.
            <br /><br />
            What the editor holds now stays in History until you close the model: Undo brings it back.
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button kind="secondary" onClick={onClose} data-testid="replace-code-cancel">
              Cancel
            </Button>
            <Button kind="primary" onClick={onConfirm} data-testid="replace-code-confirm">
              {confirm}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
