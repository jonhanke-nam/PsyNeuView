/** How a change to the store's code reaches the editor (components/editor/SourceMirror.tsx, #784). */

import { diffLines, MAX_LINES } from "@/utils/lineDiff";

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

/** Lines `from` up to `to` of the text both started from, and what is there instead. */
interface Change {
  from: number;
  to: number;
  lines: string[];
  typed: boolean;
}

/** Each separate change from `base` to `next`. */
function changes(base: string[], next: string[], typed: boolean): Change[] {
  // What both start and end with needs no comparing, and is nearly all of it.
  const most = Math.min(base.length, next.length);
  let start = 0;
  while (start < most && base[start] === next[start]) start++;
  let tail = 0;
  while (tail < most - start && base[base.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const was = base.slice(start, base.length - tail);
  const is = next.slice(start, next.length - tail);
  if (!was.length || !is.length) {
    return was.length || is.length ? [{ from: start, to: start + was.length, lines: is, typed }] : [];
  }
  const found: Change[] = [];
  let line = start; // lines of `base` passed so far
  let open: Change | null = null;
  for (const row of diffLines(was.join("\n"), is.join("\n"))) {
    if (row.kind === "same") {
      open = null;
      line++;
      continue;
    }
    if (!open) found.push((open = { from: line, to: line, lines: [], typed }));
    if (row.kind === "added") open.lines.push(row.text);
    else open.to = ++line;
  }
  return found;
}

const sameChange = (a: Change, b: Change) =>
  a.from === b.from && a.to === b.to && a.lines.length === b.lines.length && a.lines.every((l, i) => l === b.lines[i]);

/**
 * The lines, without the empty one after a final line break: many of the
 * server's edits leave that out, which changes none of the lines.
 */
function linesOf(text: string): { lines: string[]; ended: boolean } {
  const ended = text.endsWith("\n");
  return { lines: (ended ? text.slice(0, -1) : text).split("\n"), ended };
}

/**
 * `edited` with what was typed since; both started from `base`. Every separate
 * change of either is there once, and lines both added in one place are both
 * kept, the edit's first. A change both made alike is made once. Blank lines
 * aren't anyone's: typing on one that the edit took out is only an addition.
 *
 * `clash`: both changed the same lines, or the code is too long to compare, so
 * there is no telling what was meant. `text` then has those lines as they were
 * typed, never both versions; an edit is refused instead of using it.
 */
export function withTypedSince(base: string, typed: string, edited: string): { text: string; clash: boolean } {
  if (typed === base || typed === edited) return { text: edited, clash: false };
  if (edited === base) return { text: typed, clash: false };
  const { lines: from, ended: baseEnded } = linesOf(base);
  const { lines: to, ended: typedEnded } = linesOf(typed);
  const { lines: other, ended: editEnded } = linesOf(edited);
  if (Math.max(from.length, to.length, other.length) > MAX_LINES) return { text: typed, clash: true };

  // By place; at one place, lines put in come before lines changed, and the edit's before the typed ones.
  const since = changes(from, to, true);
  const all = [...changes(from, other, false), ...since].sort(
    (a, b) => a.from - b.from || Number(a.to > a.from) - Number(b.to > b.from) || Number(a.typed) - Number(b.typed),
  );
  const out: string[] = [];
  let line = 0;
  let clash = false;
  for (let i = 0; i < all.length; ) {
    // Changes that share lines of `base` go together.
    const group = [all[i++]];
    let end = group[0].to;
    while (i < all.length && (all[i].from < end || sameChange(all[i], group[0]))) {
      end = Math.max(end, all[i].to);
      group.push(all[i++]);
    }
    out.push(...from.slice(line, group[0].from));
    line = group[0].from;
    const alike = group.length === 2 && sameChange(group[0], group[1]);
    const onlyBlank = from.slice(line, end).every((l) => !l.trim());
    if (group.length > 1 && !alike && onlyBlank) {
      for (const change of group.sort((a, b) => Number(a.typed) - Number(b.typed))) out.push(...change.lines);
      line = end;
      continue;
    }
    if (group.length > 1 && !alike) clash = true;
    for (const change of alike || group.length === 1 ? [group[0]] : group.filter((c) => c.typed)) {
      out.push(...from.slice(line, change.from), ...change.lines);
      line = change.to;
    }
    out.push(...from.slice(line, end));
    line = end;
  }
  out.push(...from.slice(line));
  // The end of the file is the typed one's when that is where it was typed.
  const atEnd = typedEnded !== baseEnded || since.some((c) => c.to === from.length);
  return { text: out.join("\n") + ((atEnd ? typedEnded : editEnded) ? "\n" : ""), clash };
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
