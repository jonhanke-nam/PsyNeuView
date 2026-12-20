/**
 * The one-time notice that Automatic now means Standard, PsyNeuView's own
 * arrangement in rows, rather than show_graph's (#913, decision B).
 *
 * Someone whose default was show_graph's arrangement (set so, or the default
 * they had), or who picked it for a model, has that choice moved to Standard
 * once (graphLayoutDefaultStore's migrateToStandard). Nothing changes
 * silently (docs/design-principles.md: automatic behaviour only by consent),
 * so they are told once, with the way back to show_graph's arrangement.
 * Custom layouts, and the Library layouts reference models open on, are
 * unchanged.
 */

import { STANDARD_NOTICE_KEY } from "@/stores/graphLayoutDefaultStore";
import { useNotificationStore } from "@/stores/notificationStore";

export const STANDARD_NOTICE_TEXT =
  "Automatic layouts now use Standard, PsyNeuView's own arrangement in rows: inputs on the bottom, outputs on top, " +
  "and a loop's nodes in rows of their own. Your custom layouts are unchanged. For show_graph's arrangement, " +
  "use Custom ▾ ▸ New custom layout from show_graph.";

/** Show the notice once, if the move to Standard left it pending. */
export function noticeStandardOnce(): void {
  try {
    if (localStorage.getItem(STANDARD_NOTICE_KEY) !== "pending") return;
    localStorage.setItem(STANDARD_NOTICE_KEY, "shown");
  } catch {
    return;
  }
  useNotificationStore.getState().addNotification("info", STANDARD_NOTICE_TEXT, { key: "standard-layout", durationMs: 20000 });
}
