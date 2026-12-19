/**
 * The running-status notice (#882): what is running, how long so far, how
 * far it has got, its limit and what happens there, and how to stop it; and,
 * when it ends, what happened. The Run and Learning panels publish here; the
 * notice (ExecutionNotice) reads it, so it stays in view whichever tab or
 * panel is showing.
 *
 * Near the limit the notice asks whether to keep going. Each panel registers
 * how to stop, how to keep going and (for a run) how to run the rest.
 */
import { create } from "zustand";
import { limitWords } from "@/utils/timeLimits";

export type ExecutionKind = "run" | "learn";

export interface Going {
  kind: ExecutionKind;
  /** The composition: "Running Stroop". */
  name: string;
  /** Date.now() when it started. */
  startedAt: number;
  /** Trials (Run) or epochs (Learn) finished, of how many. */
  progress: { done: number; total: number } | null;
  /** The limit now, in seconds (Keep going adds to it); null: none known yet. */
  limitS: number | null;
  /** The setting's limit: what Keep going adds, and how near counts as near. */
  baseS: number | null;
  /** How long the last time took, in seconds, when there is a last time to go by. */
  estimateS: number | null;
  /** Seconds after startedAt when the limit's clock started: a Learn's limit
   *  counts the training only, not loading PsyNeuLink and building the model
   *  (#882). Null: from the start. */
  limitFromS: number | null;
}

export type Outcome = "finished" | "stopped" | "limit" | "error";

export interface Ended {
  kind: ExecutionKind;
  name: string;
  outcome: Outcome;
  /** Date.now() when it ended. */
  endedAt: number;
  /** Date.now() when it started: tells this one from the one before (#906). */
  startedAt?: number;
  elapsedS: number;
  /** Trials or epochs finished, of how many (a stopped one). */
  done?: number;
  total?: number;
  /** The limit it stopped at, in seconds. */
  limitS?: number;
  /** A stopped run's remaining trials: whether they can be run on their own. */
  rest?: { from: number; total: number; safe: boolean; why: string | null } | null;
  /** What a stopped learning kept, or why an error ended it. */
  note?: string;
}

export interface Actions {
  stop: (() => void) | null;
  keepGoing: (() => void) | null;
  runTheRest: (() => void) | null;
}

interface State {
  going: Going | null;
  ended: Ended | null;
  actions: Record<ExecutionKind, Actions>;
  /** The notice was put away with its × while this one was going. */
  hidden: boolean;
  start: (g: Omit<Going, "progress" | "limitS" | "baseS" | "estimateS" | "limitFromS"> & Partial<Going>) => void;
  update: (kind: ExecutionKind, patch: Partial<Going>) => void;
  end: (e: Omit<Ended, "endedAt" | "elapsedS"> & { elapsedS?: number }) => void;
  setActions: (kind: ExecutionKind, a: Partial<Actions>) => void;
  hide: () => void;
  close: () => void;
}

const NONE: Actions = { stop: null, keepGoing: null, runTheRest: null };

export const useExecutionNotice = create<State>((set, get) => ({
  going: null,
  ended: null,
  hidden: false,
  actions: { run: { ...NONE }, learn: { ...NONE } },
  start: (g) =>
    set({
      going: { progress: null, limitS: null, baseS: null, estimateS: null, limitFromS: null, ...g },
      ended: null,
      hidden: false,
    }),
  update: (kind, patch) => {
    const g = get().going;
    if (!g || g.kind !== kind) return;
    set({ going: { ...g, ...patch } });
  },
  end: (e) => {
    const g = get().going;
    if (!g || g.kind !== e.kind) return;
    const now = Date.now();
    set({
      going: null,
      ended: { ...e, startedAt: g.startedAt, endedAt: now, elapsedS: e.elapsedS ?? (now - g.startedAt) / 1000 },
    });
  },
  setActions: (kind, a) => set((s) => ({ actions: { ...s.actions, [kind]: { ...s.actions[kind], ...a } } })),
  hide: () => set({ hidden: true }),
  close: () => set({ ended: null, hidden: false }),
}));

// When it shows, how its timer reads, which finished runs it reports and when
// that report closes are the person's to set: Settings ▸ Appearance ▸
// Execution notice (#906, stores/executionNoticeSettingsStore.ts).
/** It asks whether to keep going when what is left is this share of the
 *  setting's limit: at 80% of a first limit. */
export const ASK_WHEN_LEFT = 0.2;

/** Whether the near-limit question is up. */
export function nearLimit(g: Going, elapsedS: number): boolean {
  if (g.limitS == null || g.baseS == null) return false;
  return g.limitS - (elapsedS - (g.limitFromS ?? 0)) <= g.baseS * ASK_WHEN_LEFT;
}

/** When, in seconds since it started, it reaches its limit: the limit,
 *  plus any start-up the limit doesn't count. */
export function stopsAtS(g: Going): number | null {
  return g.limitS == null ? null : g.limitS + (g.limitFromS ?? 0);
}

/** "12 s", "1 min 12 s", "2 min", "1 h 5 min". */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m} min ${r} s` : `${m} min`;
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** The running timer (#906): "3.4 s" under a minute with tenths on, then
 *  as duration() reads it: "1 min 5 s". */
export function elapsedWords(seconds: number, tenths: boolean): string {
  const s = Math.max(0, seconds);
  if (!tenths || s >= 60) return duration(s);
  return `${(Math.floor(s * 10) / 10).toFixed(1)} s`;
}

/** Whether an ended run or learning shows its summary (#906). One that needs
 *  the person (they stopped it, it hit its limit, it ended with an error, or
 *  it offers Run the rest) always does, even after its × hid it while it ran.
 *  "Finished" shows only for one that was shown while it went and took at
 *  least the setting's seconds; quick runs end quietly. */
export function endedShows(
  e: Ended,
  o: { offersRest: boolean; hidden: boolean; wasShown: boolean; finishedMinS: number },
): boolean {
  if (e.outcome !== "finished" || o.offersRest) return true;
  return !o.hidden && o.wasShown && e.elapsedS >= o.finishedMinS;
}

/** "10:42" in the person's own clock. */
export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Run: "trial 3 of 10"; Learn: "epoch 4 of 20". */
export function progressWords(kind: ExecutionKind, p: { done: number; total: number }): string {
  return `${kind === "run" ? "trial" : "epoch"} ${p.done} of ${p.total}`;
}

/** What an ended run or learning says. */
export function summary(e: Ended): string {
  const what = e.kind === "run" ? "trials" : "epochs";
  const of = e.done != null && e.total ? `; ${e.done} of ${e.total} ${what} finished` : "";
  switch (e.outcome) {
    case "finished":
      return `Finished at ${clockTime(e.endedAt)} after ${duration(e.elapsedS)}.`;
    case "limit":
      return `Stopped at the ${e.limitS ? `${limitWords(e.limitS)} ` : ""}limit at ${clockTime(e.endedAt)}${of}.`;
    case "stopped":
      return `Stopped at ${clockTime(e.endedAt)} after ${duration(e.elapsedS)}${of}.`;
    default:
      return `Ended with an error at ${clockTime(e.endedAt)}, after ${duration(e.elapsedS)}. The Execution tab says why.`;
  }
}
