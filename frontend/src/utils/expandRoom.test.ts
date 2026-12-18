import { describe, expect, it } from "vitest";
import type { Node } from "@xyflow/react";
import { roomForExpanded, withRoom, withoutRoom, ROOM_GAP, type Size } from "./expandRoom";

const node = (id: string, x: number, y: number, parentId?: string, style?: Size): Node =>
  ({
    id,
    type: style ? "compositionNode" : "mechanismNode",
    position: { x, y },
    data: { label: id },
    ...(parentId ? { parentId } : {}),
    ...(style ? { style: { width: style.w, height: style.h } } : {}),
  }) as Node;

const SIZE = { w: 100, h: 60 };
const sizeOf = (n: Node): Size =>
  n.style?.width ? { w: Number(n.style.width), h: Number(n.style.height) } : SIZE;

/** Each node's box as drawn, absolute. */
function drawn(nodes: Node[], room: ReturnType<typeof roomForExpanded>, expanded: Map<string, Size>) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const abs = (n: Node): { x: number; y: number } => {
    const p = withRoom(n.id, n.position, room);
    if (!n.parentId) return p;
    const q = abs(byId.get(n.parentId)!);
    return { x: p.x + q.x, y: p.y + q.y };
  };
  return nodes.map((n) => {
    const s = expanded.get(n.id) ?? room.frames.get(n.id) ?? sizeOf(n);
    const p = abs(n);
    return { id: n.id, parentId: n.parentId, x0: p.x, y0: p.y, x1: p.x + s.w, y1: p.y + s.h };
  });
}

type Drawn = ReturnType<typeof drawn>[number];
const overlap = (a: Drawn, b: Drawn) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.5 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.5;

function overlaps(boxes: Drawn[]): string[] {
  const out: string[] = [];
  for (const a of boxes)
    for (const b of boxes) {
      if (a.id >= b.id || a.parentId !== b.parentId) continue;
      if (overlap(a, b)) out.push(`${a.id}/${b.id}`);
    }
  return out;
}

// Three rows, as show_graph draws a small model: inputs at the bottom, a
// hidden row, outputs at the top, 40px between boxes across and 60 between rows.
const GRID = [
  node("out1", 0, 0), node("out2", 140, 0), node("out3", 280, 0),
  node("h1", 0, 120), node("h2", 140, 120), node("h3", 280, 120),
  node("in1", 0, 240), node("in2", 140, 240), node("in3", 280, 240),
];

describe("expanding a node makes room (#866)", () => {
  it("with nothing expanded, nothing moves", () => {
    const room = roomForExpanded({ nodes: GRID, expanded: new Map(), sizeOf });
    expect(room.offsets.size).toBe(0);
  });

  it("an expanded node covers nothing, grows about its centre, and keeps the rows", () => {
    const expanded = new Map([["h2", { w: 260, h: 260 }]]);
    const room = roomForExpanded({ nodes: GRID, expanded, sizeOf });
    const boxes = drawn(GRID, room, expanded);
    expect(overlaps(boxes)).toEqual([]);
    // Centre kept.
    const h2 = boxes.find((b) => b.id === "h2")!;
    expect((h2.x0 + h2.x1) / 2).toBeCloseTo(140 + 50);
    expect((h2.y0 + h2.y1) / 2).toBeCloseTo(120 + 30);
    // Rows stay rows: each row's nodes share a top, and the order of the rows holds.
    const y = (id: string) => boxes.find((b) => b.id === id)!.y0;
    for (const row of [["out1", "out2", "out3"], ["h1", "h3"], ["in1", "in2", "in3"]]) {
      expect(new Set(row.map(y)).size).toBe(1);
    }
    expect(y("out1")).toBeLessThan(y("h1"));
    expect(y("h1")).toBeLessThan(y("in1"));
    // The left/right order in each row holds.
    const x = (id: string) => boxes.find((b) => b.id === id)!.x0;
    expect(x("in1")).toBeLessThan(x("in2"));
    expect(x("in2")).toBeLessThan(x("in3"));
  });

  it("moves a side only as far as it must, leaving the gap it had up to ROOM_GAP", () => {
    // Two nodes 40px apart; h1 grows 40px wider (20 each side).
    const nodes = [node("a", 0, 0), node("b", 140, 0)];
    const expanded = new Map([["a", { w: 140, h: 60 }]]);
    const room = roomForExpanded({ nodes, expanded, sizeOf });
    const boxes = drawn(nodes, room, expanded);
    const [a, b] = boxes;
    expect(b.x0 - a.x1).toBeCloseTo(Math.min(40, ROOM_GAP));
  });

  it("a side with room to spare doesn't move", () => {
    const nodes = [node("a", 0, 0), node("far", 1000, 0)];
    const room = roomForExpanded({ nodes, expanded: new Map([["a", { w: 200, h: 100 }]]), sizeOf });
    expect(room.offsets.get("far")).toBeUndefined();
  });

  it("is exactly undone: drawn and back again gives the layout's position", () => {
    const expanded = new Map([["h2", { w: 260, h: 260 }]]);
    const room = roomForExpanded({ nodes: GRID, expanded, sizeOf });
    for (const n of GRID) expect(withoutRoom(n.id, withRoom(n.id, n.position, room), room)).toEqual(n.position);
  });

  it("two expanded nodes, in either order of arrival, cover nothing", () => {
    const expanded = new Map([["h1", { w: 220, h: 200 }], ["in3", { w: 240, h: 240 }]]);
    const a = roomForExpanded({ nodes: GRID, expanded, sizeOf });
    const b = roomForExpanded({ nodes: [...GRID].reverse(), expanded: new Map([...expanded].reverse()), sizeOf });
    expect(overlaps(drawn(GRID, a, expanded))).toEqual([]);
    expect([...b.offsets].sort()).toEqual([...a.offsets].sort());
  });

  it("every node of a three-by-three grid, expanded alone, covers nothing", () => {
    for (const n of GRID) {
      const expanded = new Map([[n.id, { w: 300, h: 300 }]]);
      const room = roomForExpanded({ nodes: GRID, expanded, sizeOf });
      expect(overlaps(drawn(GRID, room, expanded)), n.id).toEqual([]);
    }
  });

  it("inside an open composition, the frame grows and makes room for itself", () => {
    const nodes = [
      node("F", 0, 0, undefined, { w: 300, h: 140 }),
      node("m1", 20, 40, "F"),
      node("m2", 180, 40, "F"),
      node("right", 340, 0),
      node("below", 0, 180),
    ];
    const expanded = new Map([["m1", { w: 240, h: 220 }]]);
    const room = roomForExpanded({ nodes, expanded, sizeOf });
    const boxes = drawn(nodes, room, expanded);
    expect(overlaps(boxes)).toEqual([]);
    const F = boxes.find((b) => b.id === "F")!;
    // Every member lies inside its frame as drawn.
    for (const m of boxes.filter((b) => b.parentId === "F")) {
      expect(m.x0).toBeGreaterThanOrEqual(F.x0 - 0.01);
      expect(m.y0).toBeGreaterThanOrEqual(F.y0 - 0.01);
      expect(m.x1).toBeLessThanOrEqual(F.x1 + 0.01);
      expect(m.y1).toBeLessThanOrEqual(F.y1 + 0.01);
    }
    expect(room.frames.get("F")!.w).toBeGreaterThan(300);
  });

  it("a node that already overlapped the folded one is left to the overlap nudge", () => {
    const nodes = [node("a", 0, 0), node("on", 30, 10), node("b", 140, 0)];
    const room = roomForExpanded({ nodes, expanded: new Map([["a", { w: 160, h: 60 }]]), sizeOf });
    expect(room.offsets.get("on")).toBeUndefined();
  });
});
