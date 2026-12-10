/**
 * #706: which components count as recently used.
 *
 * Every component added is recorded with the time it was added, newest
 * first, each once, at most RECENT_LOG_MAX of them, and each dropped after
 * RECENT_MAX_AGE_MS. Settings ▸ Appearance ▸ Components panel ▸ Recent means
 * picks which of them the Recent sections show:
 * - "count": the last N used (the default, N = 3);
 * - "time": those used in the last k minutes or hours (default 1 hour);
 * - "session": those used since PsyNeuView was opened or reloaded.
 * The list is always newest first and never longer than RECENT_LOG_MAX.
 */
import { RECENT_DEFAULT, RECENT_MAX } from "./menuSections";

export interface RecentEntry {
  type: string;
  /** When it was added, in milliseconds since the epoch. */
  at: number;
}

export type RecentMode = "count" | "time" | "session";
export type RecentUnit = "minutes" | "hours";

export interface RecentRule {
  mode: RecentMode;
  /** "count": how many. */
  count: number;
  /** "time": how many minutes or hours back. */
  within: number;
  unit: RecentUnit;
}

export const RECENT_LOG_MAX = RECENT_MAX;
export const RECENT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const RECENT_WITHIN_DEFAULT = 1;
export const RECENT_WITHIN_MAX = 999;
export const DEFAULT_RECENT_RULE: RecentRule = { mode: "count", count: RECENT_DEFAULT, within: RECENT_WITHIN_DEFAULT, unit: "hours" };

export const isRecentMode = (v: unknown): v is RecentMode => v === "count" || v === "time" || v === "session";
export const isRecentUnit = (v: unknown): v is RecentUnit => v === "minutes" || v === "hours";

/** The log without what is older than a week, each type once, newest first, at most 10. */
export function tidyLog(log: RecentEntry[], now: number): RecentEntry[] {
  const seen = new Set<string>();
  return [...log]
    .sort((a, b) => b.at - a.at)
    .filter((e) => {
      if (now - e.at > RECENT_MAX_AGE_MS || seen.has(e.type)) return false;
      seen.add(e.type);
      return true;
    })
    .slice(0, RECENT_LOG_MAX);
}

/** The log once `type` has just been added. */
export function recordRecent(log: RecentEntry[], type: string, now: number): RecentEntry[] {
  return tidyLog([{ type, at: now }, ...log.filter((e) => e.type !== type)], now);
}

/**
 * A stored log. Before #706 it was a list of names, newest first, with no
 * times: those count as just used (a second apart, so their order holds).
 */
export function parseLog(raw: unknown, now: number): RecentEntry[] {
  if (!Array.isArray(raw)) return [];
  const log = raw
    .map((e, i): RecentEntry | null =>
      typeof e === "string" ? { type: e, at: now - i * 1000 }
      : e && typeof e.type === "string" && Number.isFinite(e.at) ? { type: e.type, at: e.at }
      : null)
    .filter((e): e is RecentEntry => e !== null);
  return tidyLog(log, now);
}

/** The components Recent shows, newest first, under the chosen rule. */
export function selectRecent(log: RecentEntry[], rule: RecentRule, now: number, sessionStart: number): string[] {
  const live = tidyLog(log, now);
  const picked =
    rule.mode === "count" ? live.slice(0, rule.count)
    : rule.mode === "time" ? live.filter((e) => now - e.at <= rule.within * (rule.unit === "hours" ? 3_600_000 : 60_000))
    : live.filter((e) => e.at >= sessionStart);
  return picked.slice(0, RECENT_LOG_MAX).map((e) => e.type);
}
