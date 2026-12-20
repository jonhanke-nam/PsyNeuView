/**
 * "The ⚙ Settings button is now hidden" (#936): shown once, after updating,
 * to someone who had the gear in the toolbar before it became a setting, off
 * by default. Nothing changes silently (docs/design-principles.md).
 *
 * Two answers: Keep the ⚙ button (turns Settings ▸ Appearance ▸ Toolbar ▸
 * Show Settings button on) and OK. Either, the ×, Escape or a click outside
 * ends it for good; a new install never sees it (stores/settingsButtonStore.ts
 * decides). It waits while the first-launch orientation offer or the
 * show_graph tab's note (#856) is still to be answered, so notes never stack.
 */

import { useEffect, useState } from "react";

import { Button } from "@/components/common/Button";
import { DialogHeader } from "@/components/common/dialog/DialogHeader";
import { useDismiss } from "@/components/common/dialog/useDismiss";
import { DIALOG_SCRIM_BOTTOM } from "@/constants/zLayers";
import { SETTINGS_BUTTON_NOTICE_TITLE, useSettingsButtonStore } from "@/stores/settingsButtonStore";
import { useShowGraphTabStore } from "@/stores/showGraphTabStore";
import { useTourStore } from "@/stores/tourStore";
import { hasSettingsBridge } from "@/utils/macAppSettings";
import { readOfferChoice, shouldOfferOrientation } from "@/utils/orientationOffer";

/** A moment after the page is up, as the orientation offer does. */
const NOTICE_DELAY_MS = 1500;

export function SettingsButtonNotice() {
  const pending = useSettingsButtonStore((s) => s.notice === "pending");
  const dismiss = useSettingsButtonStore((s) => s.dismissNotice);
  const keep = useSettingsButtonStore((s) => s.setShown);
  const showGraphNoteWaiting = useShowGraphTabStore((s) => s.notice === "pending");
  const activeTourId = useTourStore((s) => s.activeTourId);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!pending || showGraphNoteWaiting) return;
    // The orientation offer is waiting for an answer: this comes next launch.
    if (shouldOfferOrientation(readOfferChoice(), window.location.search)) return;
    const t = setTimeout(() => setShow(true), NOTICE_DELAY_MS);
    return () => clearTimeout(t);
  }, [pending, showGraphNoteWaiting]);

  const close = () => {
    dismiss();
    setShow(false);
  };
  const keepGear = () => {
    keep(true);
    close();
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
        aria-labelledby="settings-button-notice-title"
        data-testid="settings-button-notice"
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
        <DialogHeader title={SETTINGS_BUTTON_NOTICE_TITLE} titleId="settings-button-notice-title" onClose={close} />
        <div style={{ padding: "20px 28px", fontSize: "var(--pnv-fs-14)", color: "var(--pnv-text-body)", lineHeight: 1.55 }}>
          <p style={{ margin: 0 }} data-testid="settings-button-notice-text">
            The ⚙ Settings button is now hidden to keep the toolbar simple. Settings… is in the PsyNeuView ▾
            menu{hasSettingsBridge() ? " (⌘,)" : ""}.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
            <Button kind="secondary" data-testid="settings-button-notice-keep" onClick={keepGear}>
              Keep the ⚙ button
            </Button>
            <Button kind="primary" data-testid="settings-button-notice-ok" onClick={close}>
              OK
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
