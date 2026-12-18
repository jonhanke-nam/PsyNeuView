import { afterEach, describe, expect, it, vi } from "vitest";
import {
  badgedTabs,
  bringOrder,
  bringUpToDate,
  countText,
  durationWords,
  estimateMs,
  summarize,
  summaryText,
  useOutOfDate,
} from "./outOfDateStore";
import { shouldAutoRerun } from "./autoRerunStore";

describe("the out-of-date summary (#724)", () => {
  const views = {
    run: { because: ["inputs" as const] },
    learn: { because: ["learnSettings" as const] },
    showgraph: { because: ["code" as const] },
  };

  it("lists every view out of date, in a fixed order, with its reason", () => {
    const items = summarize(views, "execution", true);
    expect(items.map((i) => i.label)).toEqual(["Run results", "Learn", "show_graph"]);
    expect(items[0].because).toEqual(["inputs"]);
    expect(summaryText(items)).toBe("3 out of date: Run results · Learn · show_graph");
  });

  it("leaves out what is current", () => {
    const items = summarize({ ...views, learn: { because: [] } }, "execution", true);
    expect(items.map((i) => i.id)).toEqual(["run", "showgraph"]);
    expect(summarize({}, "execution", true)).toEqual([]);
    expect(summaryText([])).toBe("Everything is up to date");
  });

  it("counts hidden views: another tab showing, or the panel folded", () => {
    // #868: Run and Learn share the Execution tab.
    const shown = summarize(views, "execution", true);
    expect(shown.find((i) => i.id === "learn")!.hidden).toBe(false);
    expect(shown.find((i) => i.id === "run")!.hidden).toBe(false);
    expect(shown.find((i) => i.id === "showgraph")!.hidden).toBe(true);
    // Folded: every one is hidden, even on the tab that was showing.
    expect(summarize(views, "execution", false).every((i) => i.hidden)).toBe(true);
  });

  it("badges each view's tab: Run and Learn both on Execution", () => {
    const tabs = badgedTabs(summarize({ run: views.run }, "execution", true));
    expect([...tabs].sort()).toEqual(["execution"]);
    expect([...badgedTabs(summarize(views, null, true))].sort()).toEqual(["execution", "showgraph"]);
  });

  it("says the count in words", () => {
    expect(countText(1)).toBe("1 out of date");
    expect(countText(3)).toBe("3 out of date");
  });
});

describe("Bring up to date's order and estimate (#724)", () => {
  it("Learn before Run: a run uses the weights a Learn leaves", () => {
    expect(bringOrder(["run", "learn"])).toEqual(["learn", "run"]);
    expect(bringOrder(["showgraph", "run", "learn"])).toEqual(["learn", "run", "showgraph"]);
  });

  it("only what was asked for", () => {
    expect(bringOrder(["run"])).toEqual(["run"]);
    expect(bringOrder(["showgraph"])).toEqual(["showgraph"]);
    expect(bringOrder([])).toEqual([]);
  });

  it("estimates from the last durations; unknown when any is", () => {
    expect(estimateMs({ run: { lastMs: 1200 }, learn: { lastMs: 30_000 } }, ["run", "learn"])).toBe(31_200);
    expect(estimateMs({ run: { lastMs: 1200 }, learn: { lastMs: null } }, ["run", "learn"])).toBeNull();
    expect(durationWords(31_200)).toBe("about 31 s");
    expect(durationWords(200_000)).toBe("about 3 min");
  });
});

describe("bringUpToDate (#724)", () => {
  afterEach(() => useOutOfDate.setState({ views: {}, bringing: false }));

  it("redoes each ready view in dependency order, waiting for each to finish", async () => {
    const calls: string[] = [];
    const finish = (id: "run" | "learn") => () => {
      calls.push(id);
      useOutOfDate.getState().publish(id, { busy: true });
      setTimeout(() => useOutOfDate.getState().publish(id, { busy: false, because: [] }), 5);
    };
    const { publish } = useOutOfDate.getState();
    publish("run", { because: ["weights"], refresh: finish("run"), ready: true, busy: false, lastMs: 10 });
    publish("learn", { because: ["learnSettings"], refresh: finish("learn"), ready: true, busy: false, lastMs: 10 });
    await bringUpToDate();
    expect(calls).toEqual(["learn", "run"]);
    expect(useOutOfDate.getState().bringing).toBe(false);
  });

  it("skips a view that can't be redone now", async () => {
    const refresh = vi.fn();
    useOutOfDate.getState().publish("run", { because: ["inputs"], refresh, ready: false, busy: false, lastMs: 10 });
    await bringUpToDate();
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("automatic re-runs (#724)", () => {
  const base = {
    mode: "auto" as const,
    limitSeconds: 2,
    automaticView: true,
    outOfDate: true,
    ready: true,
    busy: false,
    lastMs: 800,
    codeBuilds: true,
    alreadyTried: false,
  };

  it("re-runs a quick view when automatic", () => {
    expect(shouldAutoRerun(base)).toBe(true);
  });

  it("never when the setting is Mark it out of date (the default)", () => {
    expect(shouldAutoRerun({ ...base, mode: "mark" })).toBe(false);
  });

  it("never for Learn", () => {
    expect(shouldAutoRerun({ ...base, automaticView: false })).toBe(false);
  });

  it("leaves a slow one, or one never timed, marked", () => {
    expect(shouldAutoRerun({ ...base, lastMs: 2000 })).toBe(false);
    expect(shouldAutoRerun({ ...base, lastMs: null })).toBe(false);
  });

  it("waits while the code doesn't build, something is busy, or it can't run", () => {
    expect(shouldAutoRerun({ ...base, codeBuilds: false })).toBe(false);
    expect(shouldAutoRerun({ ...base, busy: true })).toBe(false);
    expect(shouldAutoRerun({ ...base, ready: false })).toBe(false);
  });

  it("tries each state of the inputs once, so a failing run falls back to marked", () => {
    expect(shouldAutoRerun({ ...base, alreadyTried: true })).toBe(false);
  });
});
