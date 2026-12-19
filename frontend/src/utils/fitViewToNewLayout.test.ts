/**
 * Switching Layout between Auto and Custom, and Reset Custom Layout, fit the
 * view to the new layout (#895), unless the user took over meanwhile.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { useModelStore } from "@/stores/modelStore";
import { fitViewToNewLayout } from "@/utils/graphView";
import { noteLayoutMove } from "@/utils/layoutMoves";
import { noteUserViewMove } from "@/utils/viewFit";

const node = (id: string, x: number): Node => ({ id, position: { x, y: 0 }, data: {} });
const seq = () => useModelStore.getState().graphFitSeq;

beforeEach(() => {
  useModelStore.setState({ nodes: [node("a", 0), node("b", 100)] });
});

describe("fitViewToNewLayout (#895)", () => {
  it("asks the canvas to fit once the new layout is on it", async () => {
    const before = seq();
    let seenDuringChange = -1;
    const fitted = await fitViewToNewLayout(async () => {
      seenDuringChange = seq();
      useModelStore.setState({ nodes: [node("a", 5000), node("b", 5100)] });
      return null;
    });
    expect(fitted).toBe(true);
    // Not while the rebuild is out (#818), only after it.
    expect(seenDuringChange).toBe(before);
    expect(seq()).toBe(before + 1);
  });

  it("fits after a change made at once (Reset Custom Layout)", async () => {
    const before = seq();
    expect(await fitViewToNewLayout(() => undefined)).toBe(true);
    expect(seq()).toBe(before + 1);
  });

  it("leaves the view alone when the rebuild failed", async () => {
    const before = seq();
    expect(await fitViewToNewLayout(async () => "the code doesn't build")).toBe(false);
    expect(seq()).toBe(before);
  });

  it("leaves the view alone when a node was moved meanwhile (#346)", async () => {
    const before = seq();
    expect(await fitViewToNewLayout(async () => { noteLayoutMove(); return null; })).toBe(false);
    expect(seq()).toBe(before);
  });

  it("leaves the view alone when the user panned or zoomed meanwhile", async () => {
    const before = seq();
    expect(await fitViewToNewLayout(async () => { noteUserViewMove(); return null; })).toBe(false);
    expect(seq()).toBe(before);
  });

  it("has nothing to fit with no graph", async () => {
    useModelStore.setState({ nodes: [] });
    const before = seq();
    expect(await fitViewToNewLayout(() => undefined)).toBe(false);
    expect(seq()).toBe(before);
  });
});
