import { describe, expect, it } from "vitest";
import { DOCK_REACH_PX, DRAG_START_PX, dockTargetAt, isDragStart } from "./PanelDockDrag";

// The graph and the panel together: 1400 × 800 from (40, 100).
const AREA = { left: 40, top: 100, right: 1440, bottom: 900 };

describe("where a drag of the bottom panel docks it (#533)", () => {
  it("near the right edge: Right", () => {
    expect(dockTargetAt(1400, 400, AREA)).toBe("right");
    expect(dockTargetAt(AREA.right - DOCK_REACH_PX, 400, AREA)).toBe("right");
  });

  it("near the bottom edge: Bottom", () => {
    expect(dockTargetAt(600, 880, AREA)).toBe("bottom");
  });

  it("in the corner, the nearer edge", () => {
    expect(dockTargetAt(1430, 820, AREA)).toBe("right");
    expect(dockTargetAt(1340, 895, AREA)).toBe("bottom");
  });

  it("anywhere else: nothing", () => {
    expect(dockTargetAt(600, 400, AREA)).toBeNull();
    // Near the left or top edge: there is no left or top dock.
    expect(dockTargetAt(50, 400, AREA)).toBeNull();
    expect(dockTargetAt(600, 110, AREA)).toBeNull();
    // Outside the area.
    expect(dockTargetAt(20, 880, AREA)).toBeNull();
  });
});

describe("a press becomes a drag only after a few pixels (#533)", () => {
  it("a wiggle is still a press", () => {
    expect(isDragStart(2, 3)).toBe(false);
    expect(isDragStart(DRAG_START_PX - 1, 0)).toBe(false);
  });
  it("a real move is a drag", () => {
    expect(isDragStart(DRAG_START_PX, 0)).toBe(true);
    expect(isDragStart(-10, 12)).toBe(true);
  });
});
