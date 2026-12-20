/**
 * The one-time notice that Radial and Force are developer styles now (#607).
 *
 * They are listed in Automatic ▾ and in Settings only in Developer mode. A
 * person who already uses one (as the default in Settings, or for a model)
 * keeps it working, and is told once, so nothing changes silently
 * (docs/design-principles.md: automatic behaviour only by consent).
 */

import { useGraphLayoutDefaultStore, isDeveloperLayoutStyle, layoutStyleLabel } from "@/stores/graphLayoutDefaultStore";
import { stylesInUse } from "@/stores/modelLayoutStyleStore";
import { useNotificationStore } from "@/stores/notificationStore";
import { useUIStore } from "@/stores/uiStore";
import type { LayoutStyle } from "@/stores/graphSettingsStore";

export const DEVELOPER_STYLES_NOTICE_KEY = "psyneuview.graph.developerStylesNoticeShown";

/** The notice's words for the developer styles in use, or null when none are. */
export function developerStylesNoticeText(inUse: LayoutStyle[]): string | null {
  // show_graph's arrangement has its own notice (#913, layoutStandardNotice.ts).
  const used = [...new Set(inUse.filter((s) => isDeveloperLayoutStyle(s) && s !== "showgraph"))].map(layoutStyleLabel);
  if (used.length === 0) return null;
  const which = used.length === 1 ? `${used[0]}, the automatic style you use, is` : `${used.join(" and ")}, automatic styles you use, are`;
  return `${which} now under Developer mode. It keeps working where you chose it; to pick it again elsewhere, turn on Developer mode in Settings.`;
}

/** Show the notice once, when a developer style is in use and Developer mode is off. */
export function noticeDeveloperStylesOnce(): void {
  try {
    if (localStorage.getItem(DEVELOPER_STYLES_NOTICE_KEY)) return;
  } catch {
    return;
  }
  if (useUIStore.getState().developerMode) return;
  const text = developerStylesNoticeText([useGraphLayoutDefaultStore.getState().style, ...stylesInUse()]);
  if (!text) return;
  try {
    localStorage.setItem(DEVELOPER_STYLES_NOTICE_KEY, "1");
  } catch {
    // Storage blocked: it may show again next time.
  }
  useNotificationStore.getState().addNotification("info", text, { key: "developer-styles", durationMs: 12000 });
}
