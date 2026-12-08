import { beforeEach, describe, expect, it } from "vitest";
import type { Viewport } from "@xyflow/react";
import { useHistoryStore, type Snapshot } from "@/stores/historyStore";
import { useModelStore } from "@/stores/modelStore";
import {
  MERGE_MS,
  clearViewUndo,
  recordRefit,
  redoRefit,
  noteLayoutAction,
  noteModelEdited,
  refitIsNewerThanTyping,
  registerViewport,
  resetLayoutAction,
  traceChangeIsLayoutAction,
  undoRefit,
  undoableRefit,
  useViewUndoStore,
} from "./viewUndo";

const step = (description: string, source: string): Snapshot => ({
  source,
  nodes: [],
  edges: [],
  filePath: "/m.py",
  description,
  timestamp: 0,
});

const A: Viewport = { x: 0, y: 0, zoom: 1 };
const B: Viewport = { x: 40, y: -20, zoom: 0.8 };
const C: Viewport = { x: 60, y: -30, zoom: 0.7 };

let view: Viewport;

describe("undoing an automatic re-fit (#533)", () => {
  beforeEach(() => {
    useHistoryStore.getState().clear();
    useHistoryStore.getState().setRestoring(false);
    useHistoryStore.setState({ lastPushTime: 0 });
    useHistoryStore.getState().pushSnapshot(step("Opened", "a = 1"));
    useModelStore.setState({ source: "a = 1" });
    clearViewUndo();
    // The re-fits here follow a layout action, unless a test says otherwise.
    noteLayoutAction(1000);
    view = A;
    registerViewport(
      () => view,
      (v) => {
        view = v;
      },
    );
  });

  it("Undo restores the view from before the re-fit, and Redo puts it back", () => {
    recordRefit(A, B, 1000);
    view = B;
    expect(undoRefit()).toBe(true);
    expect(view).toEqual(A);
    expect(redoRefit()).toBe(true);
    expect(view).toEqual(B);
  });

  it("re-fits in quick succession merge into one entry", () => {
    recordRefit(A, B, 1000);
    recordRefit(B, C, 1000 + MERGE_MS - 1);
    view = C;
    expect(useViewUndoStore.getState().undo).toHaveLength(1);
    expect(undoRefit()).toBe(true);
    expect(view).toEqual(A);
  });

  it("re-fits further apart are separate entries", () => {
    recordRefit(A, B, 1000);
    // A second layout action, later.
    noteLayoutAction(1000 + MERGE_MS + 1);
    recordRefit(B, C, 1000 + MERGE_MS + 1);
    view = C;
    expect(undoRefit()).toBe(true);
    expect(view).toEqual(B);
    expect(undoRefit()).toBe(true);
    expect(view).toEqual(A);
  });

  it("a model edit after the re-fit makes Undo go to the edit, never past it", () => {
    recordRefit(A, B, 1000);
    view = B;
    useHistoryStore.setState({ lastPushTime: 0 });
    useHistoryStore.getState().pushSnapshot(step("Changed gain", "a = 2"));
    expect(undoableRefit()).toBeNull();
    expect(undoRefit()).toBe(false);
    expect(view).toEqual(B);
  });

  it("a re-fit after a model edit is undone first, and the edit is still next", () => {
    useHistoryStore.setState({ lastPushTime: 0 });
    useHistoryStore.getState().pushSnapshot(step("Changed gain", "a = 2"));
    recordRefit(A, B, 1000);
    view = B;
    expect(undoRefit()).toBe(true);
    expect(view).toEqual(A);
    // The next Undo is History's: the edit, untouched.
    expect(undoRefit()).toBe(false);
    expect(useHistoryStore.getState().undoDescription()).toBe("Changed gain");
  });

  it("a pan or zoom since the re-fit leaves it alone", () => {
    recordRefit(A, B, 1000);
    view = C; // the user moved the view
    expect(undoRefit()).toBe(false);
    expect(view).toEqual(C);
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
  });

  it("nothing is recorded while History restores a step", () => {
    useHistoryStore.getState().setRestoring(true);
    recordRefit(A, B, 1000);
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
  });

  it("a re-fit with no layout action before it (a notice came and went) is not recorded", () => {
    resetLayoutAction();
    recordRefit(A, B, 1000);
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
    noteLayoutAction(1000);
    recordRefit(A, B, 1000 + 5000);
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
  });

  it("only a trace starting is the user's layout action, not one going away (#366)", () => {
    // Running starts a trace: the user's doing.
    expect(traceChangeIsLayoutAction(false, true)).toBe(true);
    // An edit makes the results stale and the trace goes: a knock-on of the edit.
    expect(traceChangeIsLayoutAction(true, false)).toBe(false);
    expect(traceChangeIsLayoutAction(true, true)).toBe(false);
    expect(traceChangeIsLayoutAction(false, false)).toBe(false);
  });

  it("a re-fit after a model edit, with no layout action since, is not recorded: ⌘Z goes to the edit (#366)", () => {
    noteLayoutAction(1000);
    noteModelEdited();
    recordRefit(A, B, 1100, "a = 2");
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
    // A layout action after the edit (type, then resize a panel) still counts.
    noteLayoutAction(1200);
    recordRefit(A, B, 1300, "a = 2");
    expect(useViewUndoStore.getState().undo).toHaveLength(1);
  });

  it("a re-fit that changed nothing is not recorded", () => {
    recordRefit(A, { ...A }, 1000);
    expect(useViewUndoStore.getState().undo).toHaveLength(0);
  });

  describe("code typed but not yet a step (#533)", () => {
    const TYPED = "a = 1\n# typed";

    it("typed before the re-fit: the re-fit is undone first", () => {
      useModelStore.setState({ source: TYPED });
      recordRefit(A, B, 1000);
      view = B;
      expect(refitIsNewerThanTyping()).toBe(true);
      expect(undoRefit()).toBe(true);
      expect(view).toEqual(A);
    });

    it("typed after the re-fit: the typing is newer, and goes first", () => {
      recordRefit(A, B, 1000);
      view = B;
      useModelStore.setState({ source: TYPED });
      expect(refitIsNewerThanTyping()).toBe(false);
    });

    it("its preview landing after the re-fit does not make the re-fit stale", () => {
      useModelStore.setState({ source: TYPED });
      recordRefit(A, B, 1000);
      view = B;
      useHistoryStore.setState({ lastPushTime: 0 });
      useHistoryStore.getState().pushSnapshot(step("Model updated", TYPED));
      expect(undoableRefit()).not.toBeNull();
      expect(undoRefit()).toBe(true);
      expect(view).toEqual(A);
      // Then the preview's step is next, as before.
      expect(useHistoryStore.getState().undoDescription()).toBe("Model updated");
    });

    it("a different edit landing after the re-fit does make it stale", () => {
      useModelStore.setState({ source: TYPED });
      recordRefit(A, B, 1000);
      view = B;
      useHistoryStore.setState({ lastPushTime: 0 });
      useHistoryStore.getState().pushSnapshot(step("Changed gain", "a = 2"));
      expect(undoableRefit()).toBeNull();
    });
  });
});
