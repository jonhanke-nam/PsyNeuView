import { describe, expect, it } from "vitest";
import { learnStoppedText, limitWords } from "./timeLimits";

describe("time limits and stops, in words (#882)", () => {
  it("says a limit as a length", () => {
    expect(limitWords(120)).toBe("2-minute");
    expect(limitWords(600)).toBe("10-minute");
    expect(limitWords(90)).toBe("90-second");
    expect(limitWords(3600)).toBe("1-hour");
  });

  it("says a stopped learning as a stop, keeping what finished", () => {
    expect(learnStoppedText({ epochsFinished: 4, epochs: 20, reason: "stopped" })).toBe(
      "Learning stopped after 4 of 20 epochs; the weights from those are kept.",
    );
    expect(learnStoppedText({ epochsFinished: 7, epochs: 20, reason: "time", limit: 600 })).toBe(
      "Stopped at the 10-minute limit for learning after 7 of 20 epochs; the weights from those are kept.",
    );
  });
});
