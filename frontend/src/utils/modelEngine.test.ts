/** Restart model engine (#634): restarts, then rebuilds the open model unless the editor has unsaved edits. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useModelStore } from "@/stores/modelStore";
import { restartModelEngine } from "./modelEngine";

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    if (url === "/api/engine/restart") return new Response(JSON.stringify({ restarted: true }), { status: 200 });
    return new Response(JSON.stringify({ source: "x", model: { compositions: [], lineMap: {} } }), { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("restartModelEngine", () => {
  it("restarts, then builds the open model again", async () => {
    useModelStore.setState({ filePath: "/m.py", source: "x", savedSource: "x" });
    expect(await restartModelEngine()).toBe(true);
    expect(calls).toEqual(["/api/engine/restart", "/api/model/load"]);
  });

  it("never replaces unsaved edits with the file", async () => {
    useModelStore.setState({ filePath: "/m.py", source: "edited", savedSource: "x" });
    await restartModelEngine();
    expect(calls).toEqual(["/api/engine/restart"]);
  });
});
