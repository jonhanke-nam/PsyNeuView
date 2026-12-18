/** Run and Learn lock each other both ways (#880): the tooltips that say why. */
import { describe, expect, it } from "vitest";
import { LEARNING_BLOCKS_RUN, learnBlocked, runBlocksLearn } from "./learnControlStore";

const ready = { learnable: true, composition: "comp", neverFinishes: null, cellsValid: true, rateValid: true };

describe("Run and Learn lock each other (#880)", () => {
  it("grays out Learn while a run is going, saying how to stop it", () => {
    expect(runBlocksLearn("⌘.")).toBe("A run is in progress. Stop it beside Reset, or with ⌘.");
    expect(runBlocksLearn("Ctrl+.")).toBe("A run is in progress. Stop it beside Reset, or with Ctrl+.");
    expect(runBlocksLearn("")).toBe("A run is in progress. Stop it beside Reset.");
    expect(learnBlocked({ ...ready, runInProgress: runBlocksLearn("⌘.") })).toBe(runBlocksLearn("⌘."));
    expect(learnBlocked({ ...ready, runInProgress: null })).toBeNull();
  });

  it("still names a model with no learning first", () => {
    expect(learnBlocked({ ...ready, learnable: false, runInProgress: runBlocksLearn("⌘.") })).toBe("This model has no learning");
  });

  it("says why Run waits for learning", () => {
    expect(LEARNING_BLOCKS_RUN).toBe(
      "Learning in progress. Run will use the new weights when it finishes. Cancel it beside Learn.",
    );
  });
});
