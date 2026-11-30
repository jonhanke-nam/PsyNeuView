import { describe, it, expect } from "vitest";
import type { Node } from "@xyflow/react";
import { clampIoDrag } from "./ioRows";
import { boxesOverlap, clearDroppedNodes, dropOverlapNotice, FRAME_GAP, overlapNotice, separateOverlappingNodes, NUDGE_GAP } from "./nodeOverlap";

const mech = (id: string, x: number, y: number, parentId?: string): Node => ({
  id,
  type: "mechanismNode",
  position: { x, y },
  data: { label: id },
  ...(parentId ? { parentId } : {}),
});
const frame = (id: string, x: number, y: number): Node => ({
  id,
  type: "compositionNode",
  position: { x, y },
  style: { width: 400, height: 300 },
  data: {},
});
// Drawn sizes: a 170-wide node, and BIAS's small oval.
const SIZES: Record<string, { w: number; h: number }> = { BIAS: { w: 64, h: 40 } };
const sizeOf = (n: Node) =>
  n.type === "compositionNode"
    ? { w: n.style!.width as number, h: n.style!.height as number }
    : SIZES[n.id] ?? { w: 170, h: 40 };
const boxOf = (n: Node) => ({ ...n.position, ...sizeOf(n) });
const noOverlaps = (nodes: Node[]) => {
  const mechs = nodes.filter((n) => n.type === "mechanismNode");
  for (let i = 0; i < mechs.length; i++)
    for (let j = i + 1; j < mechs.length; j++)
      if ((mechs[i].parentId ?? "") === (mechs[j].parentId ?? "") && boxesOverlap(boxOf(mechs[i]), boxOf(mechs[j])))
        return false;
  return true;
};

describe("nudging overlapping nodes apart (#389)", () => {
  it("leaves a layout with no overlaps exactly as saved", () => {
    const nodes = [mech("A", 0, 0), mech("B", 200, 0), mech("C", 0, 100)];
    const before = nodes.map((n) => n.position);
    expect(separateOverlappingNodes(nodes, sizeOf)).toEqual([]);
    nodes.forEach((n, i) => expect(n.position).toBe(before[i]));
  });

  it("ignores boxes that only touch or overlap by a border's width", () => {
    const nodes = [mech("A", 0, 0), mech("B", 167, 0)]; // 3px overlap
    expect(separateOverlappingNodes(nodes, sizeOf)).toEqual([]);
    expect(nodes[1].position).toEqual({ x: 167, y: 0 });
  });

  it("moves only the later node, the shortest way, just clear of the other", () => {
    // WORDS_INPUT drawn 200 wide over BIAS at x=188: 30px to clear going right.
    const nodes = [mech("WORDS_INPUT", 18, 900), mech("BIAS", 188, 900), mech("COLORS_INPUT", 358, 900)];
    SIZES.WORDS_INPUT = { w: 200, h: 40 };
    try {
      expect(separateOverlappingNodes(nodes, sizeOf)).toEqual(["BIAS"]);
      expect(nodes[0].position).toEqual({ x: 18, y: 900 });
      expect(nodes[1].position).toEqual({ x: 18 + 200 + NUDGE_GAP, y: 900 });
      expect(nodes[2].position).toEqual({ x: 358, y: 900 });
      expect(noOverlaps(nodes)).toBe(true);
    } finally {
      delete SIZES.WORDS_INPUT;
    }
  });

  it("gives the same result whatever order the nodes arrive in", () => {
    const make = () => [mech("A", 0, 0), mech("B", 100, 10), mech("C", 150, 20), mech("D", 0, 30)];
    const forward = make();
    const backward = make().reverse();
    separateOverlappingNodes(forward, sizeOf);
    separateOverlappingNodes(backward, sizeOf);
    const at = (ns: Node[]) => Object.fromEntries(ns.map((n) => [n.id, n.position]));
    expect(at(backward)).toEqual(at(forward));
    expect(noOverlaps(forward)).toBe(true);
  });

  it("a node pushed onto another pushes that one the same way", () => {
    // Three tall nodes (type and role tags on) packed too tight in a row:
    // the row opens up rightwards.
    const tall = () => ({ w: 170, h: 80 });
    const nodes = [mech("A", 0, 0), mech("B", 100, 0), mech("C", 200, 0)];
    const moved = separateOverlappingNodes(nodes, tall);
    expect(moved).toEqual(["B", "C"]);
    expect(nodes.map((n) => n.position)).toEqual([
      { x: 0, y: 0 },
      { x: 170 + NUDGE_GAP, y: 0 },
      { x: 2 * (170 + NUDGE_GAP), y: 0 },
    ]);
  });

  it("separates two nodes saved at the same spot", () => {
    const nodes = [mech("A", 50, 50), mech("B", 50, 50)];
    expect(separateOverlappingNodes(nodes, sizeOf)).toEqual(["B"]);
    // 40 high vs 170 wide: down is the shorter way out.
    expect(nodes[1].position).toEqual({ x: 50, y: 50 + 40 + NUDGE_GAP });
  });

  it("compares nodes only with their siblings and leaves open frames alone", () => {
    const f = frame("F", 0, 0);
    // Inside the frame, relative coordinates: these overlap.
    const inner = [mech("I1", 20, 50, "F"), mech("I2", 30, 55, "F")];
    // Outside, at the same numbers but a different parent: no clash with I1.
    const outer = mech("O", 20, 50);
    const nodes = [f, ...inner, outer];
    const moved = separateOverlappingNodes(nodes, sizeOf);
    expect(moved).toEqual(["I2"]);
    expect(f.position).toEqual({ x: 0, y: 0 });
    expect(outer.position).toEqual({ x: 20, y: 50 });
  });

  it("settles a pile of nodes saved on top of one another", () => {
    const nodes = Array.from({ length: 12 }, (_, i) => mech(`N${i}`, (i % 3) * 20, (i % 4) * 10));
    separateOverlappingNodes(nodes, sizeOf);
    expect(noOverlaps(nodes)).toBe(true);
  });

  it("is fast on a graph the size of EGO's and well beyond", () => {
    // EGO draws 21 mechanisms: the real case, a fraction of a millisecond locally.
    const ego = Array.from({ length: 21 }, (_, i) => mech(`E${i}`, (i % 7) * 150, Math.floor(i / 7) * 35));
    let t0 = performance.now();
    separateOverlappingNodes(ego, sizeOf);
    expect(noOverlaps(ego)).toBe(true);
    expect(performance.now() - t0).toBeLessThan(20);
    // A 200-node grid packed too tight is the stress case. It takes ~45 ms on a
    // laptop and ~90 ms on CI's runner, so the bound only catches a blow-up in
    // the algorithm (#438 CI, 2026-11-26), not runner speed.
    const grid = Array.from({ length: 200 }, (_, i) => mech(`G${i}`, (i % 20) * 150, Math.floor(i / 20) * 35));
    t0 = performance.now();
    separateOverlappingNodes(grid, sizeOf);
    const ms = performance.now() - t0;
    expect(noOverlaps(grid)).toBe(true);
    expect(ms).toBeLessThan(500);
  });

  it("says once, in plain words, which nodes moved", () => {
    expect(overlapNotice(["BIAS"])).toMatch(/^Two nodes overlapped in the saved layout; moved BIAS slightly/);
    expect(overlapNotice(["A", "B", "C", "D", "E"])).toMatch(/moved A, B, C and 2 more slightly/);
    expect(overlapNotice(["BIAS"])).toMatch(/unchanged until you next move a node/);
  });

  it("says, on a drop, which nodes moved, without the saved-layout caveat (#503)", () => {
    expect(dropOverlapNotice(["PREDICTION"])).toBe("Nodes never overlap: moved PREDICTION just clear, so every node is visible.");
    expect(dropOverlapNotice(["A", "B", "C", "D"])).toMatch(/moved A, B, C and 1 more just clear/);
  });
});

describe("a dropped node gives way (#503)", () => {
  it("moves only the dropped node, just clear, the shortest way; nothing it didn't touch moves", () => {
    // B dropped onto A from above: by reading order A would be the one to move.
    const a = mech("A", 0, 30);
    const b = mech("B", 20, 0);
    const c = mech("C", 300, 300);
    const d = mech("D", 310, 310); // an overlap the drop has nothing to do with
    const nodes = [a, b, c, d];
    const [aAt, cAt, dAt] = [a.position, c.position, d.position];
    expect(clearDroppedNodes(nodes, new Set(["B"]), sizeOf)).toEqual(["B"]);
    expect([a.position, c.position, d.position]).toEqual([aAt, cAt, dAt]);
    // Up is shortest: 40 high, clear by the gap.
    expect(b.position).toEqual({ x: 20, y: 30 - 40 - NUDGE_GAP });
  });

  it("leaves a drop that lands clear exactly where it was dropped", () => {
    const b = mech("B", 500, 500);
    const nodes = [mech("A", 0, 0), b];
    expect(clearDroppedNodes(nodes, new Set(["B"]), sizeOf)).toEqual([]);
    expect(b.position).toEqual({ x: 500, y: 500 });
  });

  it("a way that runs into another node goes on past it, and the least move overall wins", () => {
    // B dropped on A; down is 38 but lands on E, so down costs 83 in all.
    const a = mech("A", 0, 0);
    const e = mech("E", 0, 45);
    const b = mech("B", 10, 10);
    const nodes = [a, e, b];
    clearDroppedNodes(nodes, new Set(["B"]), sizeOf);
    expect(a.position).toEqual({ x: 0, y: 0 });
    expect(e.position).toEqual({ x: 0, y: 45 });
    // Up: 10 + 40 + gap = 58, less than down past E.
    expect(b.position).toEqual({ x: 10, y: -40 - NUDGE_GAP });
    expect(noOverlaps(nodes)).toBe(true);
  });

  it("goes on past a node it runs into when that way is still the least", () => {
    // B dropped low on A. Down: 18, then on past E: 96 in all. Up: 78, then
    // on past U: 123. Right 168, left 188. So down, past E.
    const a = mech("A", 0, 0);
    const e = mech("E", 0, 78);
    const u = mech("U", 0, -45);
    const b = mech("B", 10, 30);
    const nodes = [a, e, u, b];
    clearDroppedNodes(nodes, new Set(["B"]), sizeOf);
    expect([a.position, e.position, u.position]).toEqual([{ x: 0, y: 0 }, { x: 0, y: 78 }, { x: 0, y: -45 }]);
    expect(b.position).toEqual({ x: 10, y: 78 + 40 + NUDGE_GAP });
    expect(noOverlaps(nodes)).toBe(true);
  });

  it("keeps the dropped node a frame's gap from an open frame, and the frame stays", () => {
    const f = frame("F", 0, 100); // 400 x 300
    const b = mech("B", 50, 70); // dropped across the frame's top edge
    const nodes = [f, b];
    expect(clearDroppedNodes(nodes, new Set(["B"]), sizeOf)).toEqual(["B"]);
    expect(f.position).toEqual({ x: 0, y: 100 });
    expect(b.position).toEqual({ x: 50, y: 100 - 40 - FRAME_GAP });
  });

  it("nodes dropped together are not obstacles to one another, and a dropped frame is left to frameRoom", () => {
    const b = mech("B", 0, 0);
    const c = mech("C", 10, 10);
    const f = frame("F", 1000, 1000);
    const nodes = [b, c, f, mech("A", 2000, 2000)];
    expect(clearDroppedNodes(nodes, new Set(["B", "C", "F"]), sizeOf)).toEqual([]);
    expect([b.position, c.position, f.position]).toEqual([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 1000, y: 1000 }]);
  });
});

describe("a dropped node gives way within its role's rows (#503, #219)", () => {
  // 100×40 nodes with roles, as clampIoDrag sees them.
  const role = (id: string, x: number, y: number, roles: string[] = []): Node => ({
    id,
    type: "mechanismNode",
    position: { x, y },
    measured: { width: 100, height: 40 },
    data: { label: id, roles },
  });
  const size = () => ({ w: 100, h: 40 });
  const withinRows = (nodes: Node[]) => (n: Node, at: { x: number; y: number }) =>
    Math.abs(clampIoDrag(n, at, nodes).y - at.y) < 0.5;
  const scene = () => {
    const out = role("out", 0, 0, ["OUTPUT"]);
    const below = role("below", 0, 45);
    const input = role("in", 0, 300, ["INPUT"]);
    const mid = role("mid", 20, 0); // dropped on the outputs' row, onto out
    return { out, below, input, mid, nodes: [out, below, input, mid] };
  };

  it("never goes above the outputs' row, even when up is the least move", () => {
    // Without the rows: up (40 + gap) is least; down runs into `below`.
    const free = scene();
    clearDroppedNodes(free.nodes, new Set(["mid"]), size);
    expect(free.mid.position.y).toBeLessThan(free.out.position.y);
    // With them: the least move they allow, sideways along the row.
    const kept = scene();
    expect(clearDroppedNodes(kept.nodes, new Set(["mid"]), size, { allowed: withinRows(kept.nodes) })).toEqual(["mid"]);
    expect(kept.mid.position).toEqual({ x: 100 + NUDGE_GAP, y: 0 });
    for (const o of [kept.out, kept.below, kept.input])
      expect(boxesOverlap({ ...o.position, ...size() }, { ...kept.mid.position, ...size() })).toBe(false);
  });

  it("an input or an output gives way only sideways, along its row", () => {
    const input = role("in", 0, 300, ["INPUT"]);
    const other = role("x", 40, 310);
    const nodes = [role("out", 0, 0, ["OUTPUT"]), other, input];
    // Up (30 + gap) would be least; left (60 + gap) is the least along the row.
    clearDroppedNodes(nodes, new Set(["in"]), size, { allowed: withinRows(nodes) });
    expect(input.position).toEqual({ x: 40 - 100 - NUDGE_GAP, y: 300 });
    expect(other.position).toEqual({ x: 40, y: 310 });
  });

  it("stays put when no way is allowed", () => {
    const { nodes, mid } = scene();
    expect(clearDroppedNodes(nodes, new Set(["mid"]), size, { allowed: () => false })).toEqual([]);
    expect(mid.position).toEqual({ x: 20, y: 0 });
  });
});
