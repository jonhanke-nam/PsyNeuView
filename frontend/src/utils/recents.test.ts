import { describe, expect, it } from "vitest";
import { DEFAULT_RECENT_RULE, RECENT_LOG_MAX, RECENT_MAX_AGE_MS, parseLog, recordRecent, selectRecent, type RecentEntry, type RecentRule } from "./recents";

const MIN = 60_000;
const HOUR = 60 * MIN;
// A fixed clock: noon, with the session started at 11:00.
const NOW = Date.UTC(2026, 11, 9, 12, 0, 0);
const SESSION = NOW - HOUR;
// Newest first: A 1 min ago, B 20 min ago, C 50 min ago, D 2 h ago, E 3 days ago.
const LOG: RecentEntry[] = [
  { type: "A", at: NOW - MIN },
  { type: "B", at: NOW - 20 * MIN },
  { type: "C", at: NOW - 50 * MIN },
  { type: "D", at: NOW - 2 * HOUR },
  { type: "E", at: NOW - 3 * 24 * HOUR },
];
const rule = (r: Partial<RecentRule>): RecentRule => ({ ...DEFAULT_RECENT_RULE, ...r });

describe("which components count as recent (#706)", () => {
  it("by default, the last 3 used", () => {
    expect(DEFAULT_RECENT_RULE).toEqual({ mode: "count", count: 3, within: 1, unit: "hours" });
    expect(selectRecent(LOG, DEFAULT_RECENT_RULE, NOW, SESSION)).toEqual(["A", "B", "C"]);
    expect(selectRecent(LOG, rule({ count: 1 }), NOW, SESSION)).toEqual(["A"]);
  });

  it("used in the last k minutes or hours", () => {
    expect(selectRecent(LOG, rule({ mode: "time" }), NOW, SESSION)).toEqual(["A", "B", "C"]);
    expect(selectRecent(LOG, rule({ mode: "time", within: 30, unit: "minutes" }), NOW, SESSION)).toEqual(["A", "B"]);
    expect(selectRecent(LOG, rule({ mode: "time", within: 5, unit: "hours" }), NOW, SESSION)).toEqual(["A", "B", "C", "D"]);
    // As the clock moves on, older ones drop out.
    expect(selectRecent(LOG, rule({ mode: "time", within: 30, unit: "minutes" }), NOW + 15 * MIN, SESSION)).toEqual(["A"]);
  });

  it("used this session; a reload starts a new one, which is empty", () => {
    expect(selectRecent(LOG, rule({ mode: "session" }), NOW, SESSION)).toEqual(["A", "B", "C"]);
    expect(selectRecent(LOG, rule({ mode: "session" }), NOW, NOW)).toEqual([]);
    // Used after the reload: in the new session.
    const after = recordRecent(LOG, "F", NOW + MIN);
    expect(selectRecent(after, rule({ mode: "session" }), NOW + MIN, NOW)).toEqual(["F"]);
  });

  it("newest first, never more than 10, in every mode; the log keeps 10 and drops what is a week old", () => {
    let log: RecentEntry[] = [];
    for (let i = 0; i < 15; i++) log = recordRecent(log, `T${i}`, NOW - (15 - i) * MIN);
    expect(log).toHaveLength(RECENT_LOG_MAX);
    expect(log[0].type).toBe("T14");
    for (const r of [rule({ count: 10 }), rule({ mode: "time", within: 999, unit: "hours" }), rule({ mode: "session" })]) {
      const got = selectRecent(log, r, NOW, 0);
      expect(got, r.mode).toHaveLength(10);
      expect(got[0], r.mode).toBe("T14");
    }
    // A week on, nothing is left.
    expect(selectRecent(log, rule({ count: 10 }), NOW + RECENT_MAX_AGE_MS + HOUR, 0)).toEqual([]);
    // Used again: moved to the front, listed once.
    expect(recordRecent(log, "T5", NOW).map((e) => e.type).slice(0, 2)).toEqual(["T5", "T14"]);
  });

  it("reads a stored log, including the old names-only list (counted as just used, in order)", () => {
    expect(parseLog(["DDM", "Linear"], NOW).map((e) => e.type)).toEqual(["DDM", "Linear"]);
    expect(parseLog([{ type: "DDM", at: NOW - 8 * 24 * HOUR }, { type: "Linear", at: NOW }], NOW).map((e) => e.type)).toEqual(["Linear"]);
    expect(parseLog("nonsense", NOW)).toEqual([]);
  });
});
