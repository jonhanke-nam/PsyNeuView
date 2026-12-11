/**
 * The two questions checkpoints ask (#722), as small cards at the bottom
 * right of the window. Neither blocks anything or takes the keyboard: they
 * are notices (docs/dialog-inventory.md), so typing carries on.
 *
 *  - **The one-time question**, on the first edit while checkpoints are off:
 *    "Keep automatic versions of your models so nothing is lost?" Yes turns
 *    them on; Not now leaves them off. Either answer is remembered and the
 *    question isn't asked again (Settings ▸ General ▸ Model files ▸ Versions
 *    has the switch). Its × hides it until the next launch, unanswered.
 *  - **Recovery**, when a model opens with unsaved edits newer than its file
 *    (kept while editing, or when the window closed): Recover puts them in
 *    the editor (one ⌘Z takes them out again), Show differences opens
 *    Versions on them, and Keep the file as is doesn't offer them again.
 *
 * Also runs the checkpoint timer (useCheckpoints), since it is mounted once.
 */

import { useState, type CSSProperties } from "react";
import { Button } from "./Button";
import { DialogCloseButton } from "./dialog/DialogHeader";
import { useCheckpoints } from "@/hooks/useCheckpoints";
import { useCheckpointsStore } from "@/stores/checkpointsStore";
import { useModelStore } from "@/stores/modelStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { record } from "@/utils/activityLog";
import { checkpointTime, declineRecovery, getCheckpoint } from "@/utils/checkpoints";
import { recordAction } from "@/utils/history";
import { recordPendingCodeEdit } from "@/hooks/useUndoRedo";

const card: CSSProperties = {
  width: 460,
  maxWidth: "calc(100vw - 32px)",
  padding: "10px 12px",
  borderRadius: 8,
  background: "var(--pnv-surface)",
  border: "1px solid var(--pnv-border)",
  boxShadow: "var(--pnv-shadow-dialog)",
  fontSize: "var(--pnv-fs-13)",
  lineHeight: 1.45,
  color: "var(--pnv-text)",
  pointerEvents: "auto",
};

export function VersionsPrompts() {
  useCheckpoints();
  const consentOpen = useCheckpointsStore((s) => s.consentOpen);
  const recovery = useCheckpointsStore((s) => s.recovery);
  const filePath = useModelStore((s) => s.filePath);
  const showRecovery = !!recovery && recovery.filePath === filePath;
  if (!consentOpen && !showRecovery) return null;
  return (
    <div
      data-testid="versions-prompts"
      style={{
        position: "fixed",
        right: 16,
        bottom: 40,
        zIndex: 8500,
        display: "flex",
        flexDirection: "column",
        gap: 8,
        alignItems: "flex-end",
        pointerEvents: "none",
      }}
    >
      {showRecovery && <RecoveryCard />}
      {consentOpen && <ConsentCard />}
    </div>
  );
}

function ConsentCard() {
  const update = useCheckpointsStore((s) => s.update);
  const setOpen = useCheckpointsStore((s) => s.setConsentOpen);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [busy, setBusy] = useState(false);

  const answer = async (yes: boolean) => {
    setBusy(true);
    try {
      await update(yes ? { enabled: true, asked: true } : { asked: true });
      record("setting", yes ? "Automatic versions turned on (first-edit question)" : "Automatic versions: Not now");
      setOpen(false);
      addNotification(
        "info",
        yes
          ? "Automatic versions are on. File ▸ Versions… lists them; Settings ▸ General ▸ Model files ▸ Versions changes how many are kept."
          : "Automatic versions stay off. You can turn them on in Settings ▸ General ▸ Model files ▸ Versions.",
        6000,
      );
    } catch (e) {
      addNotification("error", `Couldn't change the setting: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="status" aria-live="polite" data-testid="versions-consent" style={card}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span style={{ flex: 1 }}>
          <strong style={{ display: "block", marginBottom: 2 }}>Keep automatic versions of your models so nothing is lost?</strong>
          They're stored by PsyNeuView, never in your project folder.
        </span>
        <DialogCloseButton
          onClick={() => setOpen(false)}
          label="Ask me later"
          title="Hide this until PsyNeuView next starts, without answering"
          inline
          opacity={0.7}
          testId="versions-consent-dismiss"
        />
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <Button
          kind="secondary"
          disabled={busy}
          data-testid="versions-consent-no"
          data-tip="Leave automatic versions off. Settings ▸ General ▸ Model files ▸ Versions has the switch."
          onClick={() => void answer(false)}
        >
          Not now
        </Button>
        <Button
          kind="primary"
          disabled={busy}
          data-testid="versions-consent-yes"
          data-tip="Keep a version every few minutes while you edit, and before anything replaces the file"
          onClick={() => void answer(true)}
        >
          Yes
        </Button>
      </div>
    </div>
  );
}

function RecoveryCard() {
  const recovery = useCheckpointsStore((s) => s.recovery)!;
  const setRecovery = useCheckpointsStore((s) => s.setRecovery);
  const openVersions = useCheckpointsStore((s) => s.openVersions);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [busy, setBusy] = useState(false);
  const when = checkpointTime(recovery.checkpoint.at);

  const recover = async () => {
    setBusy(true);
    try {
      const { source } = await getCheckpoint(recovery.filePath, recovery.checkpoint.id);
      if (useModelStore.getState().filePath !== recovery.filePath) return;
      recordPendingCodeEdit();
      useModelStore.getState().setSource(source);
      recordAction(`Recovered the unsaved changes from ${when}`);
      record("model", `Recovered unsaved changes of ${recovery.filePath}`, { path: recovery.filePath });
      await declineRecovery(recovery.filePath, recovery.checkpoint.id).catch(() => undefined);
      setRecovery(null);
      addNotification("success", `Recovered the changes from ${when}. They aren't saved yet: press Save to keep them in the file.`, 6000);
    } catch (e) {
      addNotification("error", `Couldn't recover the changes: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  const keepFile = async () => {
    setBusy(true);
    await declineRecovery(recovery.filePath, recovery.checkpoint.id).catch(() => undefined);
    setRecovery(null);
    setBusy(false);
  };

  return (
    <div role="status" aria-live="polite" data-testid="versions-recovery" style={card}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span style={{ flex: 1 }} data-testid="versions-recovery-message">
          <strong>Recover unsaved changes from {when}?</strong>{" "}
          This model had changes that were never saved. They're still in its versions.
        </span>
        <DialogCloseButton
          onClick={() => setRecovery(null)}
          label="Decide later"
          title="Hide this until the model is next opened; the changes stay in File ▸ Versions…"
          inline
          opacity={0.7}
          testId="versions-recovery-dismiss"
        />
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
        <Button
          kind="secondary"
          disabled={busy}
          data-testid="versions-recovery-keep"
          data-tip="Leave the file and the editor as they are, and don't offer these changes again (they stay in File ▸ Versions…)"
          onClick={() => void keepFile()}
        >
          Keep the file as is
        </Button>
        <Button
          kind="secondary"
          disabled={busy}
          data-testid="versions-recovery-diff"
          data-tip="Open File ▸ Versions… on these changes, compared with the code in the editor"
          onClick={() => openVersions(recovery.checkpoint.id)}
        >
          Show differences
        </Button>
        <Button
          kind="primary"
          disabled={busy}
          data-testid="versions-recovery-recover"
          data-tip="Put the unsaved changes back in the editor. Undo takes them out again; Save writes them to the file."
          onClick={() => void recover()}
        >
          Recover
        </Button>
      </div>
    </div>
  );
}
