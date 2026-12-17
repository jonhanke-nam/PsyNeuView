import { describe, expect, it } from "vitest";
import { LEAST_PX, MARK_GAP, MARK_SIZE, meetsSolid, placeScheduleMarks, toLine, type Drawn } from "./scheduleMarkPlacement";

const R = MARK_SIZE / 2;
const box = { x0: 0, y0: 0, x1: 100, y1: 60 };
const node = { id: "A", box, square: false };
const own = { box, oval: true };
const place = (drawn: Partial<Drawn>) => placeScheduleMarks([node], { solids: [own], lines: [], ...drawn }).A;

describe("where a node's clock goes (#770)", () => {
  it("up and to the right of the outline, just clear of it", () => {
    const p = place({});
    expect(p.x).toBeGreaterThan(80);
    expect(p.y).toBeLessThan(15);
    expect(meetsSolid(p, R, box, true)).toBe(false);
    expect(meetsSolid(p, R + MARK_GAP + 2, box, true)).toBe(true);
  });

  it("turns round the node from a line, a badge or another node in its place", () => {
    const first = place({});
    const line = [{ x: first.x - 30, y: first.y - 60 }, { x: first.x + 5, y: first.y + 60 }];
    expect(toLine(place({ lines: [{ pts: line, half: 2 }] }), line)).toBeGreaterThanOrEqual(R + 2 + MARK_GAP);
    const badge = { x0: first.x - 10, y0: first.y - 10, x1: first.x + 10, y1: first.y + 10 };
    expect(meetsSolid(place({ solids: [own, { box: badge, oval: false }] }), R, badge, false)).toBe(false);
  });

  it("goes further out when every place by the node is taken", () => {
    const ring = Array.from({ length: 73 }, (_, i) => ({ x: 50 + 62 * Math.cos((i * Math.PI) / 36), y: 30 + 42 * Math.sin((i * Math.PI) / 36) }));
    const p = place({ lines: [{ pts: ring, half: 1 }] });
    expect(toLine(p, ring)).toBeGreaterThanOrEqual(R + 1);
    expect(p.x > 100 || p.y < 0).toBe(true);
  });

  it("is left out rather than cover something", () => {
    expect(place({ solids: [own, { box: { x0: -500, y0: -500, x1: 500, y1: 500 }, oval: false }] })).toBeUndefined();
  });

  it("two nodes' clocks keep apart, and the same picture gives the same places", () => {
    const b = { x0: 104, y0: 0, x1: 204, y1: 60 };
    const run = () => placeScheduleMarks([node, { id: "B", box: b, square: true }], { solids: [own, { box: b, oval: false }], lines: [] });
    const p = run();
    expect(Math.hypot(p.A.x - (p.B.x + 104), p.A.y - p.B.y)).toBeGreaterThanOrEqual(MARK_SIZE);
    expect(run()).toEqual(p);
  });
});

describe("a red or yellow sign, zoomed out (#799)", () => {
  const at = (zoom: number, drawn: Partial<Drawn> = {}, urgent = true) =>
    placeScheduleMarks([{ ...node, urgent }], { solids: [own], lines: [], ...drawn }, zoom).A;

  it("keeps its smallest size on the screen; the clock shrinks with its node", () => {
    expect(at(1).size).toBe(MARK_SIZE);
    expect(at(0.25).size * 0.25).toBeCloseTo(LEAST_PX);
    expect(at(0.25, {}, false).size).toBe(MARK_SIZE);
  });

  it("moves before it shrinks, and shrinks before it covers anything", () => {
    const first = at(0.25);
    const there = { x: first.x, y: first.y };
    const badge = { x0: there.x - 5, y0: there.y - 5, x1: there.x + 5, y1: there.y + 5 };
    const moved = at(0.25, { solids: [own, { box: badge, oval: false }] });
    expect(moved.size).toBe(first.size);
    expect(meetsSolid(moved, moved.size / 2, badge, false)).toBe(false);
    // Boxed in: no room for the full size anywhere near.
    const walls = [[-400, -400, -22, 460], [122, -400, 500, 460], [-400, -400, 500, -22], [-400, 82, 500, 460]]
      .map(([x0, y0, x1, y1]) => ({ box: { x0, y0, x1, y1 }, oval: false }));
    const tight = at(0.25, { solids: [own, ...walls] });
    expect(tight.size).toBeLessThan(first.size);
    for (const w of walls) expect(meetsSolid(tight, tight.size / 2, w.box, false)).toBe(false);
  });
});
