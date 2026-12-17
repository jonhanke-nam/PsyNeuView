/**
 * What a read-only model's box says and offers (#767): the reason it can't be
 * changed (utils/modelAccess.ts), in the model card's words, and the button
 * that helps with that reason. A box appears only when someone tries to
 * change the model, in the code editor (editor/ReadOnlyBox.tsx) or in the
 * Components panel (graph/PanelReadOnlyBox.tsx); each says where its box goes.
 *
 * It is read out, reached with Tab, and closed with × or Escape; the next try
 * brings it back.
 */

import type { CSSProperties, ReactNode, Ref } from "react";
import { Button } from "@/components/common/Button";
import { DialogCloseButton } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { openSettings } from "@/components/common/settings/sections";
import { editWords } from "@/components/layout/ModelCard";
import { useAllowEditing } from "@/hooks/useModelAccess";
import type { ModelAccess, ReadOnlyReason } from "@/utils/modelAccess";
import { requestSaveCopy } from "@/utils/saveRequest";

/** The button that helps, for each reason. */
function HelpButton({ testId, reason, onDone }: { testId: string; reason: ReadOnlyReason; onDone: () => void }) {
  const { unlock, allowCheckoutEdits } = useAllowEditing();
  const button = (name: string, label: string, onClick: () => void) => (
    <Button kind="secondary" size="slim" data-testid={`${testId}-${name}`} onClick={onClick}>
      {label}
    </Button>
  );
  if (reason === "lock" || reason === "protected") {
    return button("unlock", "Unlock this model", () => void unlock().then(onDone));
  }
  if (reason === "checkout") {
    return button("allow-checkout", "Allow edits to this checkout", () => void allowCheckoutEdits(true).then(onDone));
  }
  return button("save-copy", "Save a copy as…", () => {
    onDone();
    requestSaveCopy();
  });
}

export function ReadOnlyNotice({
  testId,
  access,
  reason,
  onClose,
  boxRef,
  style,
}: {
  /** Names the box; its buttons are `<testId>-unlock`, `-dismiss` and so on. */
  testId: string;
  access: ModelAccess;
  reason: ReadOnlyReason;
  onClose: () => void;
  boxRef?: Ref<HTMLDivElement>;
  /** Where the box goes. */
  style: CSSProperties;
}) {
  useDismiss(true, onClose);
  return (
    <div
      ref={boxRef}
      data-testid={testId}
      data-reason={reason}
      style={{
        padding: "6px 8px 8px 12px",
        background: "var(--pnv-warning-tint)",
        boxShadow: "var(--pnv-shadow-float)",
        fontSize: "var(--pnv-fs-12)",
        lineHeight: 1.45,
        color: "var(--pnv-warning-tag-text)",
        display: "flex",
        gap: 8,
        alignItems: "flex-start",
        ...style,
      }}
    >
      <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        <strong style={{ fontWeight: 600 }}>This model is read only.</strong> {editWords(access, {}).reason}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 6 }}>
          <HelpButton testId={testId} reason={reason} onDone={onClose} />
          {reason === "managed" && (
            <Button kind="link" onClick={() => openSettings("developer")}>
              Open Settings ▸ Developer
            </Button>
          )}
        </div>
      </div>
      <DialogCloseButton
        onClick={onClose}
        label="Dismiss"
        title="Dismiss (Escape)"
        color="var(--pnv-warning-tag-text)"
        inline
        testId={`${testId}-dismiss`}
      />
    </div>
  );
}

/**
 * The live region is always in the page, empty until there is something to
 * say: one added along with its first message is often not read out.
 */
export function ReadOnlyAnnouncement({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <div role="status" data-testid={testId}>
      {children}
    </div>
  );
}
