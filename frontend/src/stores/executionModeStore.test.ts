/** One execution mode for Run and Learn (#868). */
import { describe, expect, it } from "vitest";
import type { ExecutionModeInfo } from "@/types/model";
import { learnModeFor, runModeFor } from "./executionModeStore";

const mode = (id: string, learnable: boolean): ExecutionModeInfo =>
  ({ id, label: id, available: true, learnable, reason: null });
const modes = [mode("Python", false), mode("PyTorch", true)];

describe("the shared execution mode (#868)", () => {
  it("each uses its own default until one is picked", () => {
    expect(runModeFor(null, "Python")).toBe("Python");
    expect(learnModeFor(null, "PyTorch", modes)).toBe("PyTorch");
  });

  it("once picked, both use it", () => {
    const both = [mode("Python", true), mode("PyTorch", true)];
    expect(runModeFor("PyTorch", "Python")).toBe("PyTorch");
    expect(learnModeFor("Python", "PyTorch", both)).toBe("Python");
  });

  it("learning moves to a mode that can train when the one picked can't", () => {
    expect(runModeFor("Python", "Python")).toBe("Python");
    expect(learnModeFor("Python", "PyTorch", modes)).toBe("PyTorch");
  });
});
