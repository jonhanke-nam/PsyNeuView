/**
 * Whatever changes the model's code, its file or its graph takes turns (#784).
 *
 * An edit is out from the press until the server's reply is loaded, a second
 * or more on a slow computer, and much can be pressed in that time. Undo
 * pressed then took back the code typed last, and the reply put the edit on
 * top of it: the edit stayed and the typed code was gone. The rules:
 *
 * While an edit is out          What happens
 * ----------------------------  ------------------------------------------------
 * A second edit                 Waits, and is made to what the first one left.
 * The same field set again      Takes the place of the one still waiting, unless
 *                               Undo was pressed in between.
 * Typing                        Never waits. It is kept on top of the edit, not
 *                               saved, and goes in before an edit still waiting.
 *                               Typed over the same lines as the edit: the edit
 *                               is refused and the file put back as it was.
 * A live preview's reply        Dropped: the graph comes from the edit. Code
 *                               typed meanwhile is built after it.
 * Undo, Redo                    Wait their turn: after what was asked for before
 *                               them, before what is asked for later.
 * A step picked in History, or  The same, and go to the step that was picked,
 * the button in Undo's notice   however many were added meanwhile.
 * Save, autosave                Save waits, and writes what the editor holds at
 *                               its turn. Autosave starts once no edit is out.
 * Revert to a save, a version   Wait; the next edit is made to what they leave.
 * restored, a tutorial's undo
 * Another view of the graph     Waits, so it can't read the file half way.
 * The file changed outside      Read in its turn, so it is never older than the
 *                               edit.
 *
 * Undo is for the last thing done before it was pressed: the edit that is out,
 * or code typed since. When that edit is refused there is nothing to take
 * back, and Undo says so and leaves the code alone; it never takes the step
 * before instead. A Redo of that Undo does nothing either. What is typed after
 * Undo was pressed, and before its turn, stays on top of what it goes back to,
 * or nothing is undone when both change the same lines;
 * but typing that Undo was pressed in the middle of is one piece, as always.
 *
 * With no edit out, all of these act at once, as they always have; an edit
 * asked for before they are done waits for them.
 *
 * An edit that gets no reply isn't given up on by itself: a big model can take
 * minutes to build. When something has waited for SAY_AFTER_MS a notice names
 * both and has Stop waiting. Then the edit counts as refused, a reply that
 * still comes is dropped, and what waited goes ahead.
 *
 * Work done inside a turn must not ask for another and wait for it: a save
 * made in a turn passes `inTurn`, a rebuild is `rebuildGraphNow`.
 */

import { useNotificationStore } from "@/stores/notificationStore";

export const SAY_AFTER_MS = 5000;
export const WAITING_KEY = "edit-waiting";

/** Something Undo or Redo can be pressed for while an edit is out. */
interface Step {
  /** Not set until it is known. `nothing`: refused, so there is nothing to take back. */
  outcome?: "made" | "nothing";
  /** The field an edit sets, for one that takes its place. */
  key?: string;
  started?: boolean;
  replaced?: boolean;
  typing?: boolean;
  /** For an Undo or Redo: the user typed after it was pressed, before its turn. */
  typedAfter?: boolean;
}

interface Turn {
  label: string;
  stop: AbortController;
}

const noop = () => undefined;
const queued = () => edits > 0 || waiting > 0;

/** Resolves when everything asked for so far is done, or no longer waited for. */
let last: Promise<unknown> = Promise.resolve();
/** Edits asked for and not done. */
let edits = 0;
/** Anything asked for whose turn hasn't come. */
let waiting = 0;
/** The turns being taken now. */
const taking = new Set<Turn>();
/** What Undo, and Redo, would be for, newest last. Kept only while edits are out. */
let undoable: Step[] = [];
let redoable: Step[] = [];
/** Undos and Redos waiting their turn. */
const moves = new Set<Step>();
const whenDone = new Set<() => void>();

function take<T>(turn: Turn, work: (stop: AbortSignal) => Promise<T>): Promise<T> {
  taking.add(turn);
  let run: Promise<T>;
  try {
    run = work(turn.stop.signal);
  } catch (e) {
    run = Promise.reject(e);
  }
  return run.finally(() => {
    taking.delete(turn);
  });
}

/** Resolves when `run` is done or its turn is no longer waited for. */
function over(turn: Turn, run: Promise<unknown>): Promise<unknown> {
  const stopped = new Promise<void>((r) => turn.stop.signal.addEventListener("abort", () => r(), { once: true }));
  return Promise.race([run.then(noop, noop), stopped]);
}

function wait<T>(label: string, work: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const turn: Turn = { label, stop: new AbortController() };
  const say = setTimeout(() => sayWaiting(label), SAY_AFTER_MS);
  waiting++;
  // A tick later, so what asked for the edit has finished with its result.
  const run = last.then(() => new Promise((r) => setTimeout(r, 0))).then(() => {
    waiting--;
    clearTimeout(say);
    useNotificationStore.getState().dismissKey(WAITING_KEY);
    return take(turn, work);
  });
  last = over(turn, run);
  return run;
}

function sayWaiting(label: string): void {
  const [first] = taking;
  if (!first) return;
  useNotificationStore.getState().addNotification("warning", `“${first.label}” isn't done yet. ${label} is waiting for it.`, {
    key: WAITING_KEY,
    action: {
      label: "Stop waiting",
      title: `Stop waiting for “${first.label}”`,
      testId: "edit-stop-waiting",
      onClick: stopWaiting,
    },
  });
}

/** Stop waiting for what is being done now, so that what waits for it goes ahead. */
export function stopWaiting(): void {
  useNotificationStore.getState().dismissKey(WAITING_KEY);
  for (const turn of [...taking]) {
    taking.delete(turn);
    turn.stop.abort();
  }
}

/** Whether an edit is out. While one is, a live preview's reply is dropped and autosave holds off. */
export function editsOut(): boolean {
  return edits > 0;
}

/** Call `then` each time the last edit that was out is done. Returns the way to stop. */
export function onEditsDone(then: () => void): () => void {
  whenDone.add(then);
  return () => void whenDone.delete(then);
}

/** The user typed in the code: while an edit is out, that is now what Undo is for. */
export function noteTyped(): void {
  for (const move of moves) move.typedAfter = true;
  if (!queued() || undoable[undoable.length - 1]?.typing) return;
  undoable.push({ outcome: "made", typing: true });
  redoable = [];
}

/**
 * Make an edit in its turn. `made` says from its result whether it was made;
 * one that throws wasn't. Null when a newer edit with the same `key` took its
 * place. `work` is given a signal that says it is no longer waited for: it has
 * to finish then, and change nothing after it.
 */
export function inTurn<T>(
  label: string,
  work: (stop: AbortSignal) => Promise<T>,
  opts: { made: (result: T) => boolean; key?: string },
): Promise<T | null> {
  if (!queued()) {
    undoable = [];
    redoable = [];
  }
  const own: Step = { key: opts.key };
  if (opts.key) {
    const older = undoable.find((s) => s.key === opts.key && !s.started && !s.replaced);
    if (older) {
      older.replaced = true;
      undoable = undoable.filter((s) => s !== older);
    }
  }
  undoable = [...undoable, own];
  redoable = [];
  edits++;
  return wait(label, async (stop) => {
    if (own.replaced) return null;
    own.started = true;
    const result = await work(stop);
    own.outcome = opts.made(result) ? "made" : "nothing";
    return result;
  }).finally(() => {
    own.outcome ??= "nothing";
    edits--;
    if (!edits) for (const then of [...whenDone]) then();
  });
}

/** Do `work` now when no edit is out, else in its turn. Edits asked for later wait for it. */
export function afterEdits<T>(label: string, work: () => Promise<T>): Promise<T> {
  if (queued()) return wait(label, work);
  const turn: Turn = { label, stop: new AbortController() };
  const run = take(turn, work);
  last = Promise.all([last, over(turn, run)]);
  return run;
}

/** Resolves when nothing asked for so far is out: edits, and a save that is being written. */
export function turnsDone(label: string): Promise<void> {
  return queued() || taking.size > 0 ? wait(label, async () => undefined) : Promise.resolve();
}

/**
 * Take one step of Undo or Redo, for the last thing done before it was
 * pressed. `nothing` is called instead when that was an edit that wasn't made.
 * `move` is told to keep what was typed after it was pressed.
 */
export function historyTurn(redo: boolean, move: (keepTyped: boolean) => Promise<void>, nothing: () => void): Promise<void> {
  const label = redo ? "Redo" : "Undo";
  if (!queued()) return afterEdits(label, () => move(false));
  const own: Step = {};
  const target = (redo ? redoable : undoable).pop();
  (redo ? undoable : redoable).push(own);
  moves.add(own);
  return wait(label, async () => {
    moves.delete(own);
    if (target?.outcome === "nothing") {
      own.outcome = "nothing";
      nothing();
      return;
    }
    own.outcome = "made";
    await move(!!own.typedAfter && !target?.typing);
  });
}
