/**
 * Reset panel layout: the one action behind Layout ▸ Reset panel layout and
 * the button in Settings ▸ Appearance ▸ Panels.
 *
 * Every panel goes back as on a new install (stores/layoutStore.ts,
 * `resetPanelLayout`), and a short notice says what was reset. Panel layout
 * isn't part of the model's Undo history (that holds the model's code and
 * positions), so the notice carries its own Undo, which puts the layout from
 * just before back.
 */

import { useLayoutStore } from "@/stores/layoutStore";
import { loadComponentsStart } from "@/stores/componentsPanelStartStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { cornerPhrase, useLegendAnchorStore } from "@/stores/legendAnchorStore";

export const RESET_PANEL_LAYOUT_NOTICE_KEY = "reset-panel-layout";

/**
 * What the notice says was reset, naming the Legend's corner (the setting's,
 * #593) and how the Components panel now starts.
 */
export function resetPanelLayoutMessage(): string {
  const components = loadComponentsStart() === "open" ? "open" : "folded to the icon strip";
  const legend = cornerPhrase(useLegendAnchorStore.getState().startCorner);
  return `Panel layout reset: the graph alone at the default sizes, the Legend in ${legend}, and the Components panel ${components}.`;
}

export function resetPanelLayout(): void {
  const before = useLayoutStore.getState().resetPanelLayout();
  useNotificationStore.getState().addNotification("success", resetPanelLayoutMessage(), {
    key: RESET_PANEL_LAYOUT_NOTICE_KEY,
    action: {
      label: "Undo",
      title: "Put the panels back as they were",
      testId: "reset-panel-layout-undo",
      onClick: () => {
        useLayoutStore.getState().restorePanelLayout(before);
        useNotificationStore.getState().dismissKey(RESET_PANEL_LAYOUT_NOTICE_KEY);
      },
    },
  });
}
