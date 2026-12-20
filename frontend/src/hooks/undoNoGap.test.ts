import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useHistoryStore } from "@/stores/historyStore";
import { applyHistoryStep } from "./useUndoRedo";
import { recordAction } from "@/utils/history";

// #922: History used to stop recording for 2 s after every Undo or Redo, so a
// drag made straight after one was never a step and ⌘Z couldn't undo it.
// Recording is now back the moment the restored step is in place.

const FILE = "/models/stroop.py";
const SRC = "a = 1\n";
const node = (x: number): Node => ({ id: "A", position: { x, y: 0 }, data: { label: "A" } });

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  useHistoryStore.getState().clear();
  useHistoryStore.getState().setRestoring(false);
  // Steps made within half a second merge; these are separate drags.
  useHistoryStore.setState({ batchWindowMs: 0 });
  useModelStore.setState({ filePath: FILE, source: SRC, savedSource: SRC, autoLayout: false, sidecars: null, nodes: [node(0)], edges: [] });
  recordAction("Model loaded", { edit: false });
});

describe("no pause in recording after Undo or Redo (#922)", () => {
  it("a drag made at once after an Undo is a step, and ⌘Z undoes it", async () => {
    useModelStore.setState({ nodes: [node(100)] });
    recordAction("Moved A", { moves: true });
    await applyHistoryStep(false);
    expect(useModelStore.getState().nodes[0].position.x).toBe(0);
    expect(useHistoryStore.getState().isRestoring).toBe(false);

    // Straight away, no waiting: drag A somewhere else.
    useModelStore.setState({ nodes: [node(250)] });
    recordAction("Moved A", { moves: true });
    expect(useHistoryStore.getState().past.map((s) => s.description)).toEqual(["Model loaded", "Moved A"]);
    expect(useHistoryStore.getState().past[1].positions?.A.x).toBe(250);

    // ⌘Z puts back where the drag started.
    await applyHistoryStep(false);
    expect(useModelStore.getState().nodes[0].position.x).toBe(0);
  });

  it("the same after a Redo", async () => {
    useModelStore.setState({ nodes: [node(100)] });
    recordAction("Moved A", { moves: true });
    await applyHistoryStep(false);
    await applyHistoryStep(true);
    expect(useModelStore.getState().nodes[0].position.x).toBe(100);
    useModelStore.setState({ nodes: [node(40)] });
    recordAction("Moved A again", { moves: true });
    expect(useHistoryStore.getState().past).toHaveLength(3);
    await applyHistoryStep(false);
    expect(useModelStore.getState().nodes[0].position.x).toBe(100);
  });

  it("recording stays off while a second Undo is still putting its step back", async () => {
    useModelStore.setState({ nodes: [node(100)] });
    recordAction("Moved A", { moves: true });
    useModelStore.setState({ nodes: [node(200)] });
    recordAction("Moved A twice", { moves: true });
    const first = applyHistoryStep(false);
    const second = applyHistoryStep(false);
    await first;
    await second;
    expect(useHistoryStore.getState().isRestoring).toBe(false);
  });

  it("a drag made while an Undo is still putting its step back is kept too", () => {
    useHistoryStore.getState().setRestoring(true);
    useModelStore.setState({ nodes: [node(75)] });
    recordAction("Moved A", { moves: true });
    expect(useHistoryStore.getState().past.map((s) => s.description)).toEqual(["Model loaded", "Moved A"]);
  });
});
