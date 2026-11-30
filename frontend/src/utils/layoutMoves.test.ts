import { describe, expect, it } from "vitest";
import { afterDrag, layoutMoveCount, movedSince, noteDragEnd, noteDragStart, noteLayoutMove } from "./layoutMoves";

describe("layoutMoves (#444, #501)", () => {
  it("gives the latest place of each node moved since a reading", () => {
    noteLayoutMove([{ id: "before", position: { x: 0, y: 0 } }]);
    const count = layoutMoveCount();
    noteLayoutMove([{ id: "a", position: { x: 1, y: 1 } }]);
    noteLayoutMove([{ id: "a", position: { x: 5, y: 6 } }]);
    noteLayoutMove([{ id: "b", position: { x: 2, y: 3 } }]);
    const { placed, other } = movedSince(count);
    expect(other).toBe(false);
    expect([...placed.keys()].sort()).toEqual(["a", "b"]);
    expect(placed.get("a")).toEqual({ x: 5, y: 6 });
    expect(movedSince(layoutMoveCount())).toEqual({ placed: new Map(), other: false });
  });

  it("says when something other than a node moved", () => {
    const count = layoutMoveCount();
    noteLayoutMove();
    expect(movedSince(count).other).toBe(true);
  });

  it("holds work until the drag in progress ends", () => {
    const ran: string[] = [];
    afterDrag(() => ran.push("now"));
    noteDragStart();
    afterDrag(() => ran.push("later"));
    expect(ran).toEqual(["now"]);
    noteDragEnd();
    expect(ran).toEqual(["now", "later"]);
  });
});
