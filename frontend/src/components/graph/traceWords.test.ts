import { describe, expect, it } from "vitest";
import {
  BAR_LABEL,
  BAR_TOOLTIP,
  PLAY_TOOLTIP,
  STOP_LABEL,
  playButtonLabel,
  timestepCounter,
  trialOf,
  trialPosition,
} from "./traceWords";

describe("the Run Timestep bar's words (#609)", () => {
  it("is called Run Timestep, in plain words, with no internal names", () => {
    expect(BAR_LABEL).toBe("Run Timestep");
    expect(BAR_TOOLTIP).not.toMatch(/EXECUTION_SET|K×N|time step/);
    expect(STOP_LABEL).toBe("Stop stepping");
  });

  it("Play reads Play, then Pause while playing, then Play again (#338)", () => {
    let playing = false;
    expect(playButtonLabel(playing)).toBe("▶ Play");
    playing = !playing;
    expect(playButtonLabel(playing)).toBe("⏸ Pause");
    playing = !playing;
    expect(playButtonLabel(playing)).toBe("▶ Play");
    expect(PLAY_TOOLTIP).not.toContain("Auto-play");
  });

  it("counts the timestep in the run from 1", () => {
    expect(timestepCounter(2, 20)).toBe("Timestep 3 of 20");
    expect(timestepCounter(0, 1)).toBe("Timestep 1 of 1");
    expect(timestepCounter(null, 20)).toBe("Timestep — of 20");
  });

  it("shows the trial and the timestep within it at once, in place of the run | trial switch", () => {
    expect(trialPosition(0, 5, 2, 4)).toBe("Trial 1 of 5 · timestep 3 of 4 in this trial");
    expect(trialPosition(4, 5, 0, 4)).toBe("Trial 5 of 5 · timestep 1 of 4 in this trial");
    // One trial, or no trial boundaries (a build without the _debugger hook): nothing.
    expect(trialPosition(0, 1, 2, 4)).toBeNull();
    expect(trialPosition(null, 5, null, 4)).toBeNull();
  });

  it("finds the trial a timestep is in", () => {
    const boundaries = [0, 4, 8, 12, 16];
    expect(trialOf(0, boundaries)).toBe(0);
    expect(trialOf(3, boundaries)).toBe(0);
    expect(trialOf(4, boundaries)).toBe(1);
    expect(trialOf(19, boundaries)).toBe(4);
    expect(trialOf(null, boundaries)).toBeNull();
    expect(trialOf(3, [])).toBeNull();
  });
});
