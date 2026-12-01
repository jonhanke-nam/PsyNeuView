/**
 * Placing line names (#508): on their own lines, clear of each other and of
 * the nodes, the same every time.
 */
import { describe, expect, it } from "vitest";
import {
  NAME_HEIGHT, T_MAX, T_MIN, nameWidth, overlapArea, placeLineNames, pointOnLine,
  type Box, type LineToName, type P,
} from "./lineNamePlacement";

const sample = (a: P, b: P, step = 4): P[] => {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n }));
};
const line = (id: string, a: P, b: P, text: string): LineToName => ({ id, pts: sample(a, b), text });

/** The box a placed name covers, as the badge draws it. */
function nameBox(l: LineToName, places: ReturnType<typeof placeLineNames>): Box {
  const p = places[l.id];
  const c = pointOnLine(l.pts, p.t, p.off);
  const w = nameWidth(p.short ?? l.text);
  return { x0: c.x - w / 2, y0: c.y - NAME_HEIGHT / 2, x1: c.x + w / 2, y1: c.y + NAME_HEIGHT / 2 };
}

describe("line name placement (#508)", () => {
  it("puts a lone name at the middle of its line", () => {
    const l = line("a", { x: 0, y: 0 }, { x: 0, y: 300 }, "weights");
    expect(placeLineNames([l], [])).toEqual({ a: { t: 0.5, off: 0 } });
  });

  it("finds the point and the sideways shift along a line", () => {
    const pts = sample({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(pointOnLine(pts, 0.25)).toEqual({ x: 25, y: 0 });
    // Running right, the left-hand normal points up the screen... in flow
    // units y grows downward, so "left" of a rightward run is -y.
    const shifted = pointOnLine(pts, 0.5, 10);
    expect(shifted.x).toBeCloseTo(50);
    expect(Math.abs(shifted.y)).toBeCloseTo(10);
  });

  it("slides names along parallel lines so they don't overlap", () => {
    // Two vertical lines 40 apart: names centred on both would overlap.
    const lines = [
      line("a", { x: 0, y: 0 }, { x: 0, y: 400 }, "word_response_weights"),
      line("b", { x: 40, y: 0 }, { x: 40, y: 400 }, "color_response_weights"),
    ];
    const places = placeLineNames(lines, []);
    expect(overlapArea(nameBox(lines[0], places), nameBox(lines[1], places))).toBe(0);
    for (const p of Object.values(places)) {
      expect(p.t).toBeGreaterThanOrEqual(T_MIN);
      expect(p.t).toBeLessThanOrEqual(T_MAX);
      expect(p.short).toBeUndefined();
    }
  });

  it("keeps names off the nodes", () => {
    const l = line("a", { x: 0, y: 0 }, { x: 0, y: 200 }, "weights");
    const node: Box = { x0: -40, y0: 80, x1: 40, y1: 120 }; // on the line's middle
    const places = placeLineNames([l], [node]);
    expect(overlapArea(nameBox(l, places), node)).toBe(0);
    expect(places.a.t).not.toBe(0.5);
  });

  it("sets a name beside its line when nowhere along it is free", () => {
    // A short horizontal line with a node above and below its whole length
    // except a strip just above the line.
    const l = line("a", { x: 0, y: 0 }, { x: 200, y: 0 }, "w");
    const below: Box = { x0: -10, y0: 4, x1: 210, y1: 60 };
    const places = placeLineNames([l], [below]);
    expect(places.a.off).not.toBe(0);
    expect(overlapArea(nameBox(l, places), below)).toBe(0);
    // Still touching its line: the shift is about half the name's height.
    expect(Math.abs(places.a.off)).toBeLessThan(NAME_HEIGHT);
  });

  it("shortens a name, as a last resort, keeping its full text for the tooltip", () => {
    // A 100-long line between two nodes leaves room for a short name only.
    const l = line("a", { x: 0, y: 0 }, { x: 160, y: 0 }, "a_very_long_projection_name_indeed");
    const nodes: Box[] = [
      { x0: -100, y0: -60, x1: 30, y1: 60 },
      { x0: 130, y0: -60, x1: 260, y1: 60 },
    ];
    const places = placeLineNames([l], nodes);
    expect(places.a.short).toMatch(/…$/);
    expect(places.a.short!.length).toBeLessThan(l.text.length);
    for (const n of nodes) expect(overlapArea(nameBox(l, places), n)).toBe(0);
  });

  it("is the same whatever order the lines come in", () => {
    const lines = Array.from({ length: 8 }, (_, i) =>
      line(`e${i}`, { x: i * 30, y: 0 }, { x: 120 - i * 10, y: 300 }, `projection_${i}`),
    );
    const one = placeLineNames(lines, []);
    const two = placeLineNames([...lines].reverse(), []);
    expect(two).toEqual(one);
  });

  it("leaves no two of a crowd of names on each other", () => {
    // A fan of twelve lines from one point, the shape that crowds names most.
    const lines = Array.from({ length: 12 }, (_, i) =>
      line(`e${i}`, { x: 300, y: 0 }, { x: i * 50, y: 400 }, `fan_projection_${i}`),
    );
    const places = placeLineNames(lines, []);
    const boxes = lines.map((l) => nameBox(l, places));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) expect(overlapArea(boxes[i], boxes[j]), `${i} / ${j}`).toBe(0);
    }
  });
});

describe("line name placement between nodes closer than a name is tall (#513)", () => {
  it("moves the name off to one side, clear of both nodes, rather than over them", () => {
    // Two wide nodes stacked 10 units apart (less than a name's height), the
    // line running straight between them.
    const nodes: Box[] = [
      { x0: -100, y0: -40, x1: 100, y1: 0 },
      { x0: -100, y0: 10, x1: 100, y1: 50 },
    ];
    const l = line("a", { x: 0, y: 0 }, { x: 0, y: 10 }, "MappingProjection from COLOR to RESPONSE");
    const places = placeLineNames([l], nodes);
    const box = nameBox(l, places);
    for (const n of nodes) expect(overlapArea(box, n)).toBe(0);
    // The full name, since it was moved rather than shortened.
    expect(places.a.short).toBeUndefined();
  });
});

describe("line name placement, making room (#508)", () => {
  it("moves a name already placed beside its line to make room for a pair's other name", () => {
    // Botvinick: a pair of short lines 18 apart between two nodes 32 apart.
    // Centred on its line, the first name covers both; set beside them,
    // the two fit, one either side.
    const nodes: Box[] = [
      { x0: 440, y0: 420, x1: 600, y1: 550 },
      { x0: 440, y0: 582, x1: 600, y1: 740 },
    ];
    const lines = [
      line("a", { x: 511, y: 550 }, { x: 511, y: 582 }, "color_response_weights"),
      line("b", { x: 529, y: 582 }, { x: 529, y: 550 }, "response_color_weights"),
    ];
    const places = placeLineNames(lines, nodes);
    const [A, B] = lines.map((l) => nameBox(l, places));
    expect(overlapArea(A, B)).toBe(0);
    for (const n of nodes) {
      expect(overlapArea(A, n)).toBe(0);
      expect(overlapArea(B, n)).toBe(0);
    }
  });
});

describe("scheduling conditions' badges (#508)", () => {
  it("measures a badge in its own font, so a larger text scale makes it wider", () => {
    expect(nameWidth("BeforeNodes", "600 15px monospace")).toBeGreaterThan(nameWidth("BeforeNodes", "600 10px monospace"));
  });
});
