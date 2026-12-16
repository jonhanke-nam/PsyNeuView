/** How a change to the store's code reaches the editor (components/editor/SourceMirror.tsx, #784). */

import { diffLines } from "@/utils/lineDiff";

/** What to replace in `from` to get `to`: the part between what both start and end with. Null when they are the same. */
export function changedPart(from: string, to: string): { from: number; to: number; insert: string } | null {
  if (from === to) return null;
  const most = Math.min(from.length, to.length);
  let start = 0;
  while (start < most && from[start] === to[start]) start++;
  let end = 0;
  while (end < most - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  return { from: start, to: from.length - end, insert: to.slice(start, to.length - end) };
}

/**
 * `edited` with what was typed since: both started from `base`. Lines typed
 * over win; lines the edit added beside them stay.
 */
export function withTypedSince(base: string, typed: string, edited: string): string {
  if (typed === base) return edited;
  const from = base.split("\n");
  const to = typed.split("\n");
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let tail = 0;
  while (tail < from.length - start && tail < to.length - start && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  const end = from.length - tail;
  const before: string[] = [];
  const after: string[] = [];
  let line = 0; // lines of `base` passed so far
  for (const row of diffLines(base, edited)) {
    const typedOver = row.kind === "same" && line >= start && line < end;
    if (row.kind !== "removed" && !typedOver) {
      (line < start || (row.kind === "added" && line === start) ? before : after).push(row.text);
    }
    if (row.kind !== "added") line++;
  }
  return [...before, ...to.slice(start, to.length - tail), ...after].join("\n");
}

let together = 0;
const showNow = new Set<() => void>();

/** Whether the store's code is between two changes that the editor is to see as one. */
export function changingTogether(): boolean {
  return together > 0;
}

/** Call `show` after each `asOneChange`. Returns the way to stop. */
export function onChangedTogether(show: () => void): () => void {
  showNow.add(show);
  return () => void showNow.delete(show);
}

/**
 * Make several changes to the store's code that the editor shows as one. Text
 * taken out and put back would otherwise leave the cursor beside it.
 */
export function asOneChange(work: () => void): void {
  together++;
  try {
    work();
  } finally {
    together--;
    if (!together) for (const show of showNow) show();
  }
}

let lastEdit: string | null = null;

/** The code as the last edit left it, without what was typed while it was out. */
export function textOfLastEdit(): string | null {
  return lastEdit;
}

export function noteEditMade(text: string): void {
  lastEdit = text;
}
