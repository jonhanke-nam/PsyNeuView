/**
 * The app update notice's own row, under the status bar (#605 decision 3):
 * in the same place whether or not a model is open, and only while there is
 * something to say. AppUpdateNotice draws into it; empty, it takes no room.
 */

import { useStatusBarSlotStore } from "@/stores/statusBarSlotStore";

export function UpdateNoticeRow() {
  const setSlot = useStatusBarSlotStore((s) => s.setEl);
  return <div ref={setSlot} data-testid="update-notice-row" />;
}
