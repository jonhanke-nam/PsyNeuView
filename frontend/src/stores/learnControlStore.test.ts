/** Run and Learn lock each other both ways (#880): the tooltips that say why,
 *  each pointing at the button that now stops the other (#882). */
import { describe, expect, it } from "vitest";
import { learningBlocksRun, learnBlocked, runBlocksLearn } from "./learnControlStore";

const ready = { learnable: true, composition: "comp", neverFinishes: null, cellsValid: true, rateValid: true };

describe("Run and Learn lock each other (#880)", () => {
  it("grays out Learn while a run is going, pointing at Stop run", () => {
    expect(runBlocksLearn("⌘.")).toBe("A run is in progress. Stop it with Stop run, or with ⌘.");
    expect(runBlocksLearn("Ctrl+.")).toBe("A run is in progress. Stop it with Stop run, or with Ctrl+.");
    expect(runBlocksLearn("")).toBe("A run is in progress. Stop it with Stop run.");
    expect(learnBlocked({ ...ready, runInProgress: runBlocksLearn("⌘.") })).toBe(runBlocksLearn("⌘."));
    expect(learnBlocked({ ...ready, runInProgress: null })).toBeNull();
  });

  it("still names a model with no learning first", () => {
    expect(learnBlocked({ ...ready, learnable: false, runInProgress: runBlocksLearn("⌘.") })).toBe("This model has no learning");
  });

  it("grays out Run while Learn trains, pointing at Stop learning", () => {
    expect(learningBlocksRun("⌘.")).toBe(
      "Learning in progress. Run will use the new weights when it finishes. Stop it with Stop learning, or with ⌘.",
    );
    expect(learningBlocksRun("")).toBe(
      "Learning in progress. Run will use the new weights when it finishes. Stop it with Stop learning.",
    );
  });
});
