/** The running-status notice's words and its near-limit question (#882). */
import { beforeEach, describe, expect, it } from "vitest";
import {
  duration,
  elapsedWords,
  endedShows,
  nearLimit,
  progressWords,
  stopsAtS,
  summary,
  useExecutionNotice,
  type Ended,
  type Going,
} from "./executionNoticeStore";

const going = (p: Partial<Going> = {}): Going => ({
  kind: "run",
  name: "Stroop",
  startedAt: 0,
  progress: null,
  limitS: 120,
  baseS: 120,
  estimateS: null,
  limitFromS: null,
  ...p,
});

describe("the running-status notice (#882)", () => {
  beforeEach(() => useExecutionNotice.setState({ going: null, ended: null, hidden: false }));

  it("says lengths of time plainly", () => {
    expect(duration(12.7)).toBe("12 s");
    expect(duration(72)).toBe("1 min 12 s");
    expect(duration(120)).toBe("2 min");
    expect(duration(3900)).toBe("1 h 5 min");
    expect(progressWords("run", { done: 3, total: 10 })).toBe("trial 3 of 10");
    expect(progressWords("learn", { done: 4, total: 20 })).toBe("epoch 4 of 20");
  });

  it("asks at 80% of the limit, and again near the limit Keep going made", () => {
    expect(nearLimit(going(), 95)).toBe(false);
    expect(nearLimit(going(), 96)).toBe(true);
    expect(nearLimit(going({ limitS: 240 }), 200)).toBe(false); // kept going
    expect(nearLimit(going({ limitS: 240 }), 216)).toBe(true);
    expect(nearLimit(going({ limitS: null }), 1e6)).toBe(false); // no limit
    // A Learn's limit counts the training, not its 5 s start-up (#882).
    const learn = going({ kind: "learn", limitFromS: 5 });
    expect(nearLimit(learn, 100)).toBe(false);
    expect(nearLimit(learn, 101)).toBe(true);
    expect(stopsAtS(learn)).toBe(125);
    expect(stopsAtS(going())).toBe(120);
    expect(stopsAtS(going({ limitS: null }))).toBe(null);
  });

  it("says how it ended: a stop is a stop", () => {
    const at = new Date(2026, 11, 18, 10, 41).getTime();
    expect(summary({ kind: "run", name: "Stroop", outcome: "limit", endedAt: at, elapsedS: 120, limitS: 120, done: 6, total: 10 }))
      .toMatch(/^Stopped at the 2-minute limit at 10:41.*; 6 of 10 trials finished\.$/);
    expect(summary({ kind: "learn", name: "XOR", outcome: "finished", endedAt: at, elapsedS: 185 }))
      .toMatch(/^Finished at 10:41.* after 3 min 5 s\.$/);
    expect(summary({ kind: "learn", name: "XOR", outcome: "stopped", endedAt: at, elapsedS: 30, done: 4, total: 20 }))
      .toMatch(/after 30 s; 4 of 20 epochs finished\.$/);
  });

  it("keeps one at a time, and an update for the other kind changes nothing", () => {
    const s = useExecutionNotice.getState();
    s.start({ kind: "run", name: "Stroop", startedAt: Date.now() });
    s.update("learn", { limitS: 5 });
    expect(useExecutionNotice.getState().going?.limitS).toBeNull();
    s.update("run", { limitS: 120, progress: { done: 1, total: 2 } });
    s.end({ kind: "run", name: "Stroop", outcome: "finished" });
    expect(useExecutionNotice.getState().going).toBeNull();
    expect(useExecutionNotice.getState().ended?.outcome).toBe("finished");
  });

  it("ticks in tenths of a second under a minute, whole seconds after (#906)", () => {
    expect(elapsedWords(0, true)).toBe("0.0 s");
    expect(elapsedWords(3.47, true)).toBe("3.4 s");
    expect(elapsedWords(59.99, true)).toBe("59.9 s");
    expect(elapsedWords(60, true)).toBe("1 min");
    expect(elapsedWords(65.4, true)).toBe("1 min 5 s");
    expect(elapsedWords(3.47, false)).toBe("3 s"); // tenths off: as before
  });

  it('says "Finished" only for runs of the setting\'s length; a stop, a limit, an error or Run the rest always (#906)', () => {
    const ended = (p: Partial<Ended> = {}): Ended => ({ kind: "run", name: "Stroop", outcome: "finished", endedAt: 0, elapsedS: 1, ...p });
    const quiet = { offersRest: false, hidden: false, wasShown: true, finishedMinS: 5 };
    expect(endedShows(ended({ elapsedS: 4.9 }), quiet)).toBe(false);
    expect(endedShows(ended({ elapsedS: 5 }), quiet)).toBe(true);
    expect(endedShows(ended({ elapsedS: 0.2 }), { ...quiet, finishedMinS: 0 })).toBe(true); // 0: every run shown
    expect(endedShows(ended({ elapsedS: 0.2 }), { ...quiet, finishedMinS: 0, wasShown: false })).toBe(false);
    expect(endedShows(ended({ elapsedS: 30 }), { ...quiet, hidden: true })).toBe(false); // put away with its ×
    // Something that needs the person shows however quick, unshown or hidden it was.
    const any = { offersRest: false, hidden: true, wasShown: false, finishedMinS: 60 };
    for (const outcome of ["stopped", "limit", "error"] as const) {
      expect(endedShows(ended({ outcome, elapsedS: 0.1 }), any)).toBe(true);
    }
    expect(endedShows(ended({ elapsedS: 0.1 }), { ...any, offersRest: true })).toBe(true);
  });

  it("remembers which run ended, so a quick one isn't taken for the one before (#906)", () => {
    const s = useExecutionNotice.getState();
    s.start({ kind: "run", name: "Stroop", startedAt: 1234 });
    s.end({ kind: "run", name: "Stroop", outcome: "finished" });
    expect(useExecutionNotice.getState().ended?.startedAt).toBe(1234);
  });
});
