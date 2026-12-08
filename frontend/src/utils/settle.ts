/**
 * Messages round the editor wait for the text to settle (#636).
 *
 * While someone types, the editor's sync status and its error banner used to
 * change with each keystroke: "sync error" went at the first key and came
 * back after the next preview, over and over. A message that changes now
 * holds what it showed while keys are still coming, and takes its new value
 * once no key has been pressed for `SETTLE_MS`. A change with no typing
 * behind it ("syncing…" after the pause, a save's result) shows at once.
 *
 * Pure, so it is unit-tested in node; the hook is hooks/useSettledValue.ts.
 */

/** How long after the last keystroke the text counts as settled. */
export const SETTLE_MS = 700;

/**
 * How long to wait before showing a new value: none if the last keystroke
 * was `settleMs` or more ago, otherwise the rest of that time.
 */
export function settleWaitMs(now: number, lastTypedAt: number, settleMs = SETTLE_MS): number {
  if (!(lastTypedAt > 0)) return 0;
  return Math.max(0, lastTypedAt + settleMs - now);
}
