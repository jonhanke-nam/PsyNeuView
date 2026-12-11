/**
 * Help ▾ in the toolbar: the one place for help. (#292)
 *
 * Matches the Mac app's Help menu, and a Windows app's when there is one. It
 * gathers what was spread about rather than replacing anything: the Tutorials
 * menu, Settings ▸ About and the diagnostics still open from where they did.
 *
 *   Keyboard Shortcuts     the read-only reference (also ⌘/ and "?")
 *   Tutorials and walkthroughs   opens the Tutorials menu
 *   Report a Problem…      in the Mac app, Settings ▸ Problem reports, which
 *                          explains the app's own Help ▸ Report a Problem…;
 *                          in a browser, Settings ▸ About, where Download
 *                          diagnostics is
 *   View Logs              in the Mac app, its Logs window; in a browser,
 *                          PsyNeuView's own server log (not on a hosted one)
 *   Restart model engine
 *   Restart PsyNeuView     the Mac app only: the server and this page, asking
 *                          first about unsaved changes (#729)
 *   Check for Updates…     the Mac app only: its Check for App Updates…
 *   About PsyNeuView       Settings ▸ About, with the versions in its row
 *
 * Each item shows only where it can work (#729): the Mac app's through its
 * settings bridge, and only when the app says it can (an older app can't).
 *
 * Last in the toolbar and pushed to its right-hand end, so adding it moves
 * none of the controls before it.
 */


import { Z_MENU } from "@/constants/zLayers";
import { MENU_ROW_HOVER, menuRowColours, toggleColours } from "@/components/common/toolbarStyles";
// Closes on Escape through useMenuBarMenu, which uses useDismiss (docs/dialog-inventory.md).
import { useMenuBarMenu } from "./menuBar";
import { openSettings } from "@/components/common/settings/sections";
import { displayBinding } from "@/shortcuts/binding";
import { openShortcutsReference } from "@/shortcuts/reference";
import { useResolvedShortcuts } from "@/shortcuts/useAppShortcuts";
import { useEffect, useState } from "react";
import { hasSettingsBridge, macAppCan, runMacAppAction } from "@/utils/macAppSettings";
import { record as recordActivity } from "@/utils/activityLog";
import { restartModelEngine } from "@/utils/modelEngine";
import { restartPsyNeuView } from "@/utils/restartPsyNeuView";
import { fetchServerInfo } from "@/utils/diagnostics";
import { versionsLine } from "@/utils/versionsLine";
import { useMacAppSettings } from "@/components/common/MacAppSettingsSection";
import { useServerLogStore } from "@/components/common/ServerLogDialog";
import { useNotificationStore } from "@/stores/notificationStore";
import type { SettingsInfo } from "@/components/common/settings/types";

/** Asks the Tutorials menu to open, for Help ▸ Tutorials and walkthroughs. */
export const OPEN_TUTORIALS_MENU = "psyneuview:open-tutorials-menu";

/** `/api/settings/info`, read the first time the menu opens (for the versions). */
function useServerInfo(open: boolean): SettingsInfo | null {
  const [info, setInfo] = useState<SettingsInfo | null>(null);
  useEffect(() => {
    if (!open || info) return;
    let live = true;
    fetchServerInfo()
      .then((i) => live && setInfo(i))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open, info]);
  return info;
}

/** Run a Mac app action; say why when the app can't. */
function runOnMac(action: Parameters<typeof runMacAppAction>[0]) {
  runMacAppAction(action).catch((e) =>
    useNotificationStore.getState().addNotification("error", String((e as Error)?.message ?? e)),
  );
}

export function HelpMenu() {
  // The last of the menu bar's menus (#712): hovering from Tutorials opens it,
  // and the arrow keys reach it.
  const { open, setOpen, ref, triggerProps, onMenuKeyDown } = useMenuBarMenu("help", () =>
    recordActivity("menu", "Help menu opened"),
  );

  const inMacApp = hasSettingsBridge();
  const { settings: mac } = useMacAppSettings();
  const info = useServerInfo(open);
  const hosted = info?.deployment?.mode === "hosted";
  const versions = versionsLine({
    app: mac?.app?.version,
    psyneuview: info?.psyneuview.version,
    psyneulink: info?.psyneulink.version,
  });
  const showServerLog = useServerLogStore((st) => st.show);

  const shortcuts = useResolvedShortcuts();
  const referenceKey = (() => {
    const s = shortcuts.find((x) => x.id === "help.shortcuts");
    return s ? displayBinding(s.binding) : "";
  })();

  const choose = (what: string, action: () => void) => {
    recordActivity("menu", `Help ▸ ${what}`);
    setOpen(false);
    action();
  };

  const items: ({ id: string; label: string; title: string; keys?: string; detail?: string; run: () => void } | false)[] = [
    {
      id: "shortcuts",
      label: "Keyboard Shortcuts",
      title: "Every keyboard shortcut, and which ones you have changed",
      keys: referenceKey,
      run: openShortcutsReference,
    },
    {
      id: "tutorials",
      label: "Tutorials and walkthroughs",
      title: "Guided walkthroughs (also the Tutorials menu)",
      run: () => window.dispatchEvent(new CustomEvent(OPEN_TUTORIALS_MENU)),
    },
    {
      id: "report",
      label: "Report a Problem…",
      title: hasSettingsBridge()
        ? "How Help ▸ Report a Problem… in the app's menu bar sends a report"
        : "Download diagnostics to send with a problem report (Settings ▸ About)",
      run: () => openSettings(hasSettingsBridge() ? "reports" : "about"),
    },
    // The app's Logs window; in a browser, the server's own lines. Not on a
    // hosted PsyNeuView, whose log is many people's.
    inMacApp
      ? macAppCan(mac, "openLogs") && {
          id: "logs",
          label: "View Logs",
          title: "Open the Mac app's Logs window: the server's output and the app's own lines",
          run: () => runOnMac("openLogs"),
        }
      : !hosted && {
          id: "logs",
          label: "View Logs",
          title: "PsyNeuView's own recent server log lines (no files or personal details)",
          run: showServerLog,
        },
    {
      id: "restart-engine",
      label: "Restart model engine",
      title: "Start the processes that build and run models afresh, if a model error seems stuck",
      run: () => void restartModelEngine(),
    },
    macAppCan(mac, "restartPsyNeuView") && {
      id: "restart-psyneuview",
      label: "Restart PsyNeuView",
      title: "Restart the PsyNeuView server and reload this window; asks first about unsaved changes",
      run: () => void restartPsyNeuView(),
    },
    macAppCan(mac, "checkNow") && {
      id: "check-updates",
      label: "Check for Updates…",
      title: "Look for a new version of the PsyNeuView app now",
      run: () => runOnMac("checkNow"),
    },
    {
      id: "about",
      label: "About PsyNeuView",
      title: versions ? `About PsyNeuView: ${versions}` : "Versions and links (Settings ▸ About)",
      detail: versions || undefined,
      run: () => openSettings("about"),
    },
  ];

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block", marginLeft: "auto" }}>
      <button
        {...triggerProps}
        style={{
          fontSize: "var(--pnv-fs-13)",
          padding: "4px 10px",
          cursor: "pointer",
          ...toggleColours(open),
          borderRadius: 4,
        }}
        data-tip="Keyboard shortcuts, tutorials, reporting a problem, and About"
        data-testid="help-menu-button"
      >
        Help {"▾"}
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Help"
          data-testid="help-menu-list"
          data-pnv-menu="Help"
          onKeyDown={onMenuKeyDown}
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            // Right-aligned: the button sits at the toolbar's right-hand end.
            right: 0,
            zIndex: Z_MENU,
            minWidth: 240,
            background: "var(--pnv-surface)",
            border: "1px solid var(--pnv-border)",
            borderRadius: 6,
            boxShadow: "var(--pnv-shadow-popover)",
            padding: 4,
          }}
        >
          {items.filter((item) => item !== false).map((item) => (
            <button
              key={item.id}
              role="menuitem"
              data-testid={`help-menu-${item.id}`}
              onClick={() => choose(item.label, item.run)}
              data-tip={item.title}
              style={{
                width: "100%",
                fontSize: "var(--pnv-fs-12)",
                textAlign: "left",
                padding: "5px 8px",
                border: "none",
                borderRadius: 4,
                ...menuRowColours(false),
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = MENU_ROW_HOVER)}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              <span style={{ whiteSpace: "nowrap" }}>
                {item.label}
                {item.detail && (
                  <span
                    data-testid={`help-menu-${item.id}-detail`}
                    style={{ display: "block", fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-faint)" }}
                  >
                    {item.detail}
                  </span>
                )}
              </span>
              {item.keys && (
                <span style={{ fontSize: "var(--pnv-fs-11)", color: "var(--pnv-text-faint)", whiteSpace: "nowrap" }}>
                  {item.keys}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
