/**
 * #828: renaming a port on the graph checks the name as the Inspector does
 * (#198), and a refused name never reaches the server.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { portRenameProblem, renamePort } from "./nodeActions";

describe("portRenameProblem (#828)", () => {
  const names = ["RESULT", "copy"];
  it("takes a new name of letters, digits, _ and -", () => {
    expect(portRenameProblem("stim", names, "copy", "echo")).toBeNull();
    expect(portRenameProblem("stim", names, "copy", "_echo-2")).toBeNull();
    expect(portRenameProblem("stim", names, "copy", "copy")).toBeNull();
  });
  it("refuses another port's name", () => {
    expect(portRenameProblem("stim", names, "copy", "RESULT")).toBe('Port "RESULT" already exists on stim.');
  });
  it("refuses what isn't a name", () => {
    for (const bad of ["2nd", "a b", "x.y", ""]) {
      expect(portRenameProblem("stim", names, "copy", bad)).toMatch(/^Invalid port name/);
    }
  });
});

describe("renamePort (#828)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("sends nothing for a refused, empty or unchanged name", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await renamePort("stim", "output", ["RESULT", "copy"], "copy", "RESULT")).toBe('Port "RESULT" already exists on stim.');
    expect(await renamePort("stim", "output", ["RESULT", "copy"], "copy", "  ")).toBeNull();
    expect(await renamePort("stim", "output", ["RESULT", "copy"], "copy", "copy ")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});
