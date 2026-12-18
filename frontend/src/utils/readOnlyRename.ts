/**
 * #867: on a read-only model, a port's name or its element names can't be
 * changed, and saying nothing made one person's screen look broken next to
 * another's. Where the rename would be offered, hovering says why, and a
 * double-click (or a click into the names) says it again briefly, with
 * **Save a copy as…** (#767). Editable models are unchanged.
 */

import { useNotificationStore } from "@/stores/notificationStore";
import { requestSaveCopy } from "@/utils/saveRequest";

export const READ_ONLY_PORT_RENAME_TIP = "Read only: save a copy to rename ports";
export const READ_ONLY_ELEMENT_NAMES_TIP = "Read only: save a copy to name elements";

/** One notice at a time: a second double-click shows it again in place. */
export const READ_ONLY_RENAME_NOTICE_KEY = "read-only-rename";

/** Say briefly why the rename isn't offered, with Save a copy as…. */
export function sayReadOnlyRename(message: string = READ_ONLY_PORT_RENAME_TIP): void {
  const notices = useNotificationStore.getState();
  notices.addNotification("info", message, {
    key: READ_ONLY_RENAME_NOTICE_KEY,
    action: {
      label: "Save a copy as…",
      title: "Save an editable copy of this model",
      testId: "read-only-rename-save-copy",
      onClick: () => {
        useNotificationStore.getState().dismissKey(READ_ONLY_RENAME_NOTICE_KEY);
        requestSaveCopy();
      },
    },
  });
}
