import { describe, expect, it } from "vitest";
import { changeLabel, checkpointTime, checkpointWhen } from "./checkpoints";
import { reasonLabel, type Checkpoint } from "@/stores/checkpointsStore";

const base: Checkpoint = { id: "a", at: 0, reason: "save", name: null, built: null, size: 1, extras: [] };

describe("checkpoint words (#722)", () => {
  it("says when: the time today, the date on another day, how long ago within a day", () => {
    const now = new Date(2026, 11, 10, 15, 54).getTime();
    const at = new Date(2026, 11, 10, 15, 42).getTime() / 1000;
    expect(checkpointTime(at, now)).toBe("3:42 PM");
    expect(checkpointWhen(at, now)).toBe("3:42 PM, 12 min ago");
    const yesterday = new Date(2026, 11, 9, 9, 5).getTime() / 1000;
    expect(checkpointTime(yesterday, now)).toBe("Dec 9, 9:05 AM");
    const lastWeek = new Date(2026, 11, 3, 9, 5).getTime() / 1000;
    expect(checkpointWhen(lastWeek, now)).toBe("Dec 3, 9:05 AM");
  });

  it("sizes the change, and says nothing for the oldest kept", () => {
    expect(changeLabel({ ...base, change: { added: 12, removed: 3 } })).toBe("+12 −3");
    expect(changeLabel({ ...base, change: { added: 0, removed: 0 } })).toBe("no change");
    expect(changeLabel({ ...base, change: { added: 35, removed: 0, first: true } })).toBeNull();
    expect(changeLabel(base)).toBeNull();
  });

  it("words each reason", () => {
    expect(reasonLabel({ reason: "save" })).toBe("Before save");
    expect(reasonLabel({ reason: "editing" })).toBe("While editing");
    expect(reasonLabel({ reason: "graph", detail: "rename a node" })).toBe("Before: rename a node");
    expect(reasonLabel({ reason: "assistant" })).toBe("Before the assistant's change");
  });
});
