/**
 * "Help fix problems automatically?" (#796): asked once, as a small card at
 * the bottom right that blocks nothing and takes no key (a notice,
 * docs/dialog-inventory.md).
 *
 * Nothing can be sent yet, so it is asked only in developer mode, and says
 * that nothing is sent whatever the answer. Off until someone says yes.
 */
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "./Button";
import { DeveloperBadge } from "./DeveloperBadge";
import { DisclosureDetails } from "./Disclosure";
import { DialogCloseButton } from "./dialog/DialogHeader";
import { AutomaticReportsList } from "./AutomaticReportsList";
import { useAutomaticReportsShown, useAutomaticReportsStore } from "@/stores/automaticReportsStore";
import { useCheckpointsStore } from "@/stores/checkpointsStore";
import { useNotificationStore } from "@/stores/notificationStore";

const card: CSSProperties = {
  position: "fixed",
  right: 16,
  bottom: 40,
  zIndex: 8500,
  width: 460,
  maxWidth: "calc(100vw - 32px)",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  background: "var(--pnv-surface)",
  border: "1px solid var(--pnv-border)",
  boxShadow: "var(--pnv-shadow-dialog)",
  fontSize: "var(--pnv-fs-13)",
  lineHeight: 1.45,
  color: "var(--pnv-text)",
};

export function AutomaticReportsQuestion() {
  const load = useAutomaticReportsStore((s) => s.load);
  useEffect(() => void load(), [load]);
  const shown = useAutomaticReportsShown();
  const status = useAutomaticReportsStore((s) => s.status);
  const later = useAutomaticReportsStore((s) => s.later);
  // One question at a time: automatic versions' cards use the same corner.
  const another = useCheckpointsStore((s) => s.consentOpen || s.recovery !== null);
  if (!shown || !status || status.asked || later || another) return null;
  return <Question />;
}

function Question() {
  const list = useAutomaticReportsStore((s) => s.status!.list);
  const setOn = useAutomaticReportsStore((s) => s.setOn);
  const setLater = useAutomaticReportsStore((s) => s.setLater);
  const setLookOpen = useAutomaticReportsStore((s) => s.setLookOpen);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const [busy, setBusy] = useState(false);

  const answer = async (yes: boolean) => {
    setBusy(true);
    const ok = await setOn(yes);
    setBusy(false);
    if (!ok) {
      addNotification("error", useAutomaticReportsStore.getState().error ?? "Couldn't change the setting");
      return;
    }
    if (yes) setLookOpen(true);
    else addNotification("info", "Automatic problem reports stay off. The switch is in Settings ▸ Developer.", 6000);
  };

  return (
    <div role="status" aria-live="polite" data-testid="automatic-reports-question" style={card}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span style={{ flex: 1 }}>
          <strong style={{ display: "block", marginBottom: 2 }}>
            Help fix problems automatically?
            <DeveloperBadge />
          </strong>
          This is still being built, and <strong>nothing can be sent yet</strong>. Say yes to see the report PsyNeuView
          would put together about crashes, errors and memory. It stays on this computer, and you'll be asked again
          before any report is sent.
        </span>
        <DialogCloseButton
          onClick={setLater}
          label="Ask me later"
          title="Hide this until PsyNeuView next starts, without answering"
          inline
          opacity={0.7}
          testId="automatic-reports-question-dismiss"
        />
      </div>
      <DisclosureDetails
        summary="What a report would hold, and never holds"
        style={{ marginTop: 6 }}
        summaryStyle={{ fontSize: "var(--pnv-fs-12)" }}
        summaryTestId="automatic-reports-question-list"
      >
        {/* Scrolls on its own, so the answers stay in view. */}
        <div style={{ padding: "6px 0 0 16px", maxHeight: "calc(100vh - 330px)", overflow: "auto" }}>
          <AutomaticReportsList list={list} />
        </div>
      </DisclosureDetails>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
        <Button
          kind="secondary"
          disabled={busy}
          data-testid="automatic-reports-question-no"
          data-tip="Leave it off. Settings ▸ Developer has the switch."
          onClick={() => void answer(false)}
        >
          No
        </Button>
        <Button
          kind="primary"
          disabled={busy}
          data-testid="automatic-reports-question-yes"
          data-tip="Turn it on and see the report. Nothing is sent."
          onClick={() => void answer(true)}
        >
          Yes, show me
        </Button>
      </div>
    </div>
  );
}
