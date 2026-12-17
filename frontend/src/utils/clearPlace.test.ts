import { describe, expect, it } from "vitest";
import { clearPlace, type Box } from "./clearPlace";

const node = (x0: number, y0: number, w = 100, h = 40): Box => ({ x0, y0, x1: x0 + w, y1: y0 + h });

describe("a clear place over the graph (#770)", () => {
  it("is the top, in the middle, when nothing is there", () => {
    expect(clearPlace(900, 600, 300, 40, { solid: [], lines: [] })).toEqual({ x: 300, y: 12 });
  });
  it("is beside a node at the top, as near the middle as it can be", () => {
    const at = clearPlace(900, 600, 300, 40, { solid: [node(400, 10)], lines: [] })!;
    expect(at.y).toBe(12);
    expect(at.x + 300 <= 394 || at.x >= 506).toBe(true);
  });
  it("is the bottom when the top is full", () => {
    expect(clearPlace(900, 600, 300, 40, { solid: [node(0, 0, 900, 60)], lines: [] })).toEqual({ x: 300, y: 548 });
  });
  it("keeps clear of lines, unless told they don't count", () => {
    expect(clearPlace(900, 600, 300, 40, { solid: [], lines: [{ x: 450, y: 30 }] })!.x).not.toBe(300);
    const lines = Array.from({ length: 90 }, (_, i) => Array.from({ length: 60 }, (_, j) => ({ x: i * 10, y: j * 10 }))).flat();
    expect(clearPlace(900, 600, 300, 40, { solid: [node(400, 10)], lines })).toBeNull();
    expect(clearPlace(900, 600, 300, 40, { solid: [node(400, 10)], lines }, true)).not.toBeNull();
  });
  it("is nowhere when it doesn't fit", () => {
    expect(clearPlace(900, 600, 300, 40, { solid: [node(0, 0, 900, 600)], lines: [] })).toBeNull();
    expect(clearPlace(200, 600, 300, 40, { solid: [], lines: [] })).toBeNull();
  });
});
