/**
 * The words in the code editor's header (#606): the cursor, the sync status,
 * read only, and whether Insert ▾ can be used. Pure, so they are tested
 * without an editor.
 */

import type { ReadOnlyReason } from "@/utils/modelAccess";

/**
 * Where the cursor is: "Line 12, col 4", or "12:4" when the header is
 * narrow. The tooltip always says it in full, with the length of the file.
 */
export function cursorWords(
  line: number,
  col: number,
  totalLines: number | null,
  narrow: boolean,
): { text: string; tip: string } {
  const of = totalLines ? ` of ${totalLines}` : "";
  return {
    text: narrow ? `${line}:${col}` : `Line ${line}, col ${col}`,
    tip: `Line ${line}${of}, column ${col}`,
  };
}

/**
 * What the live preview last did. `codeError`: the code built nothing (an
 * error in it); `offline`: the backend didn't answer; `failed`: it answered
 * with an error of its own; `notSaved`: a save from the editor was refused.
 */
export type SyncStatus = "idle" | "syncing" | "synced" | "codeError" | "offline" | "failed" | "notSaved";
export type ShownSyncStatus = Exclude<SyncStatus, "idle">;

/** The statuses that show a word, in the order their slot lays them out. */
export const SYNC_SHOWN: ShownSyncStatus[] = ["syncing", "synced", "codeError", "offline", "failed", "notSaved"];

/**
 * The longest word the status can show. The slot is always this wide, so the
 * controls beside it never move as the status changes (#636).
 */
export const SYNC_WIDEST = "Error on line 9999";

/**
 * The status's word and tooltip. "sync error" used to cover every failure
 * (#606 B15); each cause now has its own words.
 */
export function syncWords(
  status: ShownSyncStatus,
  errorLine: number | null,
  detail?: string | null,
): { label: string; tip: string } {
  switch (status) {
    case "syncing":
      return { label: "syncing…", tip: "Updating the graph from the code" };
    case "synced":
      return { label: "synced", tip: "The graph shows this code" };
    case "codeError":
      return errorLine
        ? {
            label: `Error on line ${errorLine}`,
            tip: `The code has an error on line ${errorLine}, so the graph still shows the last code that worked`,
          }
        : {
            label: "Code error",
            tip: "The code has an error, so the graph still shows the last code that worked",
          };
    case "offline":
      return {
        label: "No backend",
        tip: "Can't reach PsyNeuView's backend, so the graph wasn't updated. It tries again when you next type.",
      };
    case "failed":
      return {
        label: "Not updated",
        tip: `The backend couldn't update the graph from this code${detail ? ` (${detail})` : ""}. It tries again when you next type.`,
      };
    case "notSaved":
      return { label: "Not saved", tip: `Couldn't save${detail ? `: ${detail}` : ""}` };
  }
}

/** Why a read-only model can't be changed, short enough for a tooltip. */
export const READ_ONLY_WHY: Record<ReadOnlyReason, string> = {
  managed: "it is part of the PsyNeuLink that PsyNeuView installed",
  checkout: "edits to your PsyNeuLink checkout are turned off",
  permanent: "its file is protected permanently",
  protected: "its file is protected",
  lock: "the model is locked",
};

/** The header's "Read only" tooltip. */
export function readOnlyTip(reason: ReadOnlyReason | null): string {
  return reason
    ? `Read only: ${READ_ONLY_WHY[reason]}. The model card (click the model's name in the toolbar) says what helps.`
    : "Read only";
}

/**
 * Whether Insert ▾ can be used, and why not (#606 B1, B2): never into a
 * read-only model, and only into the model's code, not a side file.
 */
export function insertState(opts: {
  readOnly: boolean;
  reason: ReadOnlyReason | null;
  sourceView: boolean;
  sourceName: string;
}): { disabled: boolean; tip: string } {
  if (opts.readOnly) {
    return {
      disabled: true,
      tip: `Can't insert code: ${opts.reason ? READ_ONLY_WHY[opts.reason] : "the model is read only"}`,
    };
  }
  if (!opts.sourceView) {
    return { disabled: true, tip: `Code goes into the model's code: switch the file back to ${opts.sourceName}` };
  }
  return { disabled: false, tip: "Insert a piece of PsyNeuLink code at the cursor" };
}
