/**
 * "The show_graph tab is now a developer setting" (#856): shown once, after
 * updating, to someone who had the bottom panel's show_graph tab before it
 * became a developer's setting; it is kept on for them. Nothing changes silently (docs/design-principles.md).
 *
 * Two answers: Open the setting (Settings ▸ Developer, scrolled to it) and
 * OK. Either, the ×, Escape or a click outside ends it for good; a new
 * install never sees it (utils/showGraphTabSetting.ts decides). It waits
 * while the first-launch orientation offer is still to be answered, so the
 * two never stack.
 */

import { useEffect, useState } from "react";

import { Button } from "@/components/common/Button";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { openSettings } from "@/components/common/settings/sections";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { useShowGraphTabStore } from "@/stores/showGraphTabStore";
import { useTourStore } from "@/stores/tourStore";
import { DeveloperText } from "@/components/common/DeveloperText";
import { readOfferChoice, shouldOfferOrientation } from "@/utils/orientationOffer";
import { SHOW_GRAPH_NOTICE_TITLE, SHOW_GRAPH_SETTING_PATH } from "@/utils/showGraphTabSetting";

/** A moment after the page is up, as the orientation offer does. */
const NOTICE_DELAY_MS = 1500;

/** Bring the setting's checkbox into view once Settings has drawn it. */
function scrollToSetting(tries = 20) {
  const el = document.getElementById("show-graph-tab-toggle");
  if (el) {
    el.scrollIntoView({ block: "center" });
    el.focus();
  } else if (tries > 0) {
    requestAnimationFrame(() => scrollToSetting(tries - 1));
  }
}

export function ShowGraphTabNotice() {
  const pending = useShowGraphTabStore((s) => s.notice === "pending");
  const dismiss = useShowGraphTabStore((s) => s.dismissNotice);
  const activeTourId = useTourStore((s) => s.activeTourId);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!pending) return;
    // The orientation offer is waiting for an answer: this comes next launch.
    if (shouldOfferOrientation(readOfferChoice(), window.location.search)) return;
    const t = setTimeout(() => setShow(true), NOTICE_DELAY_MS);
    return () => clearTimeout(t);
  }, [pending]);

  const close = () => {
    dismiss();
    setShow(false);
  };
  const openSetting = () => {
    close();
    openSettings("developer");
    requestAnimationFrame(() => scrollToSetting());
  };

  useDismiss(show && pending, close);

  if (!show || !pending || activeTourId !== null) return null;

  return (
    <div
      onClick={close}
      style={{
        position: "fixed",
        inset: 0,
        bottom: DIALOG_SCRIM_BOTTOM,
        background: "var(--pnv-scrim)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="show-graph-tab-notice-title"
        data-testid="show-graph-tab-notice"
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--pnv-surface)",
          borderRadius: 12,
          width: "92%",
          maxWidth: 520,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "var(--pnv-shadow-dialog)",
        }}
      >
        <DialogHeader title={SHOW_GRAPH_NOTICE_TITLE} titleId="show-graph-tab-notice-title" onClose={close} />
        <div style={{ padding: "20px 28px", fontSize: "var(--pnv-fs-14)", color: "var(--pnv-text-body)", lineHeight: 1.55 }}>
          <p style={{ margin: "0 0 10px" }}>
            {/* "purple" and "developer things" in the purple they name (#934). */}
            <DeveloperText
              on="light"
              text="The bottom panel's show_graph tab, PsyNeuLink's own drawing of the model, is now a developer setting. It is kept on for you, with its name in purple, the color of developer things."
            />
          </p>
          <p style={{ margin: 0 }}>
            To hide it, turn off <strong data-testid="show-graph-tab-notice-setting">{SHOW_GRAPH_SETTING_PATH}</strong>.
            Nothing else has changed.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
            <Button kind="secondary" data-testid="show-graph-tab-notice-open" onClick={openSetting}>
              Open the setting
            </Button>
            <Button kind="primary" data-testid="show-graph-tab-notice-ok" onClick={close}>
              OK
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
