/**
 * A value that changes only once the editor's text has settled (#636).
 *
 * Returns `value`, except that while keys are being pressed in the editor it
 * keeps returning what it last showed, and takes the new value once no key
 * has been pressed for SETTLE_MS (utils/settle.ts). A change with no typing
 * behind it is returned at once.
 */
import { useEffect, useState } from "react";
import { useEditorTypingStore } from "@/stores/editorTypingStore";
import { SETTLE_MS, settleWaitMs } from "@/utils/settle";

export function useSettledValue<T>(value: T, settleMs = SETTLE_MS): T {
  const lastTypedAt = useEditorTypingStore((s) => s.lastTypedAt);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (Object.is(shown, value)) return;
    const wait = settleWaitMs(Date.now(), lastTypedAt, settleMs);
    if (wait === 0) {
      setShown(value);
      return;
    }
    const id = setTimeout(() => setShown(value), wait);
    return () => clearTimeout(id);
  }, [value, lastTypedAt, shown, settleMs]);
  return shown;
}
