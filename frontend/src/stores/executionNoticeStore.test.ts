/** The running-status notice's words and its near-limit question (#882). */
import { beforeEach, describe, expect, it } from "vitest";
import { duration, nearLimit, progressWords, stopsAtS, summary, useExecutionNotice, type Going } from "./executionNoticeStore";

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
});
