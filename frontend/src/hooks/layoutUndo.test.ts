import { describe, it, expect, beforeEach, vi } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { useHistoryStore, sameLayoutOnScreen } from "@/stores/historyStore";
import { applyHistoryStep } from "./useUndoRedo";
import { recordAction } from "@/utils/history";

// #607 (and #895's finding): a switch between Automatic and Custom is a
// History step of its own, and Undo puts back the mode a step was taken in,
// with that mode's positions, and fits the view to them. Before, the switch
// was dropped as a repeat, so ⌘Z after it undid the move before it and put
// Custom positions on screen under an Automatic label, without a refit.

const FILE = "/models/stroop.py";
const SRC = "a = 1\n";
const node = (x: number): Node => ({ id: "A", position: { x, y: 0 }, data: { label: "A" } });
const saves: string[] = [];

beforeEach(() => {
  saves.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).includes("save-layout")) saves.push(String(url));
      return new Response("{}", { status: 200 });
    }),
  );
  useHistoryStore.getState().clear();
  useHistoryStore.getState().setRestoring(false);
  useModelStore.setState({ filePath: FILE, source: SRC, savedSource: SRC, autoLayout: false, sidecars: null, nodes: [node(0)], edges: [] });
  recordAction("Model loaded", { edit: false });
});

describe("move in Custom, switch to Automatic, ⌘Z (#607, #895)", () => {
  it("the switch is its own step, and Undo goes back to Custom with Custom's positions and a refit", async () => {
    // Move a node in Custom.
    useModelStore.setState({ nodes: [node(100)] });
    recordAction("Moved A", { edit: false, moves: true });
    // Switch to Automatic: same code, new positions, a step of its own.
    useModelStore.getState().setAutoLayout(true);
    useModelStore.setState({ nodes: [node(7)] });
    recordAction("Switched to Automatic", { edit: false });
    expect(useHistoryStore.getState().past.map((s) => s.description)).toEqual(["Model loaded", "Moved A", "Switched to Automatic"]);

    const fits = useModelStore.getState().graphFitSeq;
    await applyHistoryStep(false);
    const s = useModelStore.getState();
    // Back in Custom, the label agreeing with the positions shown.
    expect(s.autoLayout).toBe(false);
    expect(s.nodes[0].position.x).toBe(100);
    expect(s.graphFitSeq).toBe(fits + 1);

    // Redo: Automatic again, its positions, a refit, and no custom layout written.
    saves.length = 0;
    await applyHistoryStep(true);
    expect(useModelStore.getState().autoLayout).toBe(true);
    expect(useModelStore.getState().nodes[0].position.x).toBe(7);
    expect(useModelStore.getState().graphFitSeq).toBe(fits + 2);
    expect(saves).toEqual([]);
  });

  it("a step in the same mode does not refit", async () => {
    useModelStore.setState({ nodes: [node(50)] });
    recordAction("Moved A", { edit: false, moves: true });
    const fits = useModelStore.getState().graphFitSeq;
    await applyHistoryStep(false);
    expect(useModelStore.getState().graphFitSeq).toBe(fits);
    expect(useModelStore.getState().autoLayout).toBe(false);
  });
});

describe("sameLayoutOnScreen", () => {
  it("tells layouts apart, and a step from before #607 matches any", () => {
    expect(sameLayoutOnScreen({ auto: true, active: null }, { auto: false, active: null })).toBe(false);
    expect(sameLayoutOnScreen({ auto: false, active: "a" }, { auto: false, active: "b" })).toBe(false);
    expect(sameLayoutOnScreen({ auto: false, active: "a" }, { auto: false, active: "a" })).toBe(true);
    expect(sameLayoutOnScreen(undefined, { auto: false, active: "a" })).toBe(true);
  });
});
