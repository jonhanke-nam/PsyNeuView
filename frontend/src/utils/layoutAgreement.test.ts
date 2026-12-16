import { describe, it, expect } from "vitest";
import {
  COURSE_CORNER,
  COURSE_EXTRA_PIECES,
  loopLook,
  measureAgreement,
  measureCourse,
  measureCourses,
  measureSelfLoops,
  measureShapes,
  share,
  sharpestCorner,
  type Box,
  type Center,
  type DrawnLoop,
  type LinePiece,
} from "./layoutAgreement";
import { shapeFromShowGraph } from "./nodeShape";

const box = (cx: number, cy: number, w = 100, h = 40): Box => ({ x: cx - w / 2, y: cy - h / 2, w, h });

// show_graph: `a` and `b` on the top row (a left of b), `c` below them.
const reference = new Map<string, Center>([
  ["a", { x: 50, y: 20 }],
  ["b", { x: 150, y: 20 }],
  ["c", { x: 100, y: 100 }],
]);

describe("measureAgreement", () => {
  it("scores the same picture, scaled, as full agreement", () => {
    const drawn = new Map([
      ["a", box(150, 60)],
      ["b", box(450, 60)],
      ["c", box(300, 300)],
    ]);
    const r = measureAgreement(drawn, reference);
    expect(r.matched).toBe(3);
    expect(r.rows).toEqual({ agree: 3, pairs: 3 });
    expect(r.order).toEqual({ agree: 1, pairs: 1 });
    expect(r.overlaps).toEqual([]);
  });

  it("counts a row out of order, and a node off its row", () => {
    const drawn = new Map([
      ["a", box(450, 60)], // swapped with b
      ["b", box(150, 60)],
      ["c", box(300, 30)], // now above the others
    ]);
    const r = measureAgreement(drawn, reference);
    expect(r.order).toEqual({ agree: 0, pairs: 1 });
    expect(r.rows).toEqual({ agree: 1, pairs: 3 });
  });

  it("allows a couple of pixels of rounding within a row", () => {
    const drawn = new Map([
      ["a", box(150, 60)],
      ["b", box(450, 61.5)],
      ["c", box(300, 300)],
    ]);
    expect(share(measureAgreement(drawn, reference).rows)).toBe(1);
  });

  it("lists nodes show_graph doesn't draw, and overlapping boxes", () => {
    const drawn = new Map([
      ["a", box(150, 60)],
      ["b", box(200, 60)], // overlaps a
      ["x", box(800, 60)],
    ]);
    const r = measureAgreement(drawn, reference);
    expect(r.unmatched).toEqual(["x"]);
    expect(r.matched).toBe(2);
    expect(r.overlaps).toEqual([["a", "b"]]);
  });

  it("doesn't count boxes that only touch", () => {
    const drawn = new Map([
      ["a", box(150, 60)],
      ["b", box(250, 60)],
    ]);
    expect(measureAgreement(drawn, reference).overlaps).toEqual([]);
  });
});

describe("measureShapes (#385)", () => {
  const reference = new Map([
    ["RESPONSE", { shape: "doublecircle", w: 115, h: 115 }],
    ["COLOR INPUT", { shape: "oval", w: 150, h: 36 }],
    ["LC", { shape: "octagon", w: 54, h: 36 }],
  ]);

  it("agrees where the kind is show_graph's and the proportions are within 5%", () => {
    const drawn = new Map([
      ["RESPONSE", { shape: "doublecircle", w: 130, h: 130 }],
      ["COLOR INPUT", { shape: "oval", w: 175, h: 43 }],
      ["LC", { shape: "octagon", w: 63, h: 42 }],
      ["not in show_graph", { shape: "oval", w: 10, h: 10 }],
    ]);
    expect(measureShapes(drawn, reference, shapeFromShowGraph)).toMatchObject({ agree: 3, nodes: 3, off: [], mismatches: [] });
  });

  it("names a circle drawn as an oval, and a wrong kind", () => {
    const drawn = new Map([
      ["RESPONSE", { shape: "doublecircle", w: 160, h: 60 }],
      ["COLOR INPUT", { shape: "oval", w: 150, h: 36 }],
      ["LC", { shape: "oval", w: 54, h: 36 }],
    ]);
    const { agree, nodes, off, mismatches } = measureShapes(drawn, reference, shapeFromShowGraph);
    expect([agree, nodes]).toEqual([1, 3]);
    expect(off).toEqual(["RESPONSE: aspect 2.67, show_graph 1.00", "LC: oval, show_graph octagon"]);
    expect(mismatches.map((m) => [m.node, m.expected.kind, m.actual.shape])).toEqual([
      ["RESPONSE", "doublecircle", "doublecircle"],
      ["LC", "octagon", "oval"],
    ]);
  });
});

// #771: a self-loop's side and size against show_graph's.
describe("measureSelfLoops", () => {
  /** A loop on a circle of radius `r`, its far point `reach` out at `angle`. */
  const loop = (r: number, reach: number, angle: number): DrawnLoop => {
    const at = (d: number, a: number) => ({ x: 500 + d * Math.cos(a), y: 300 + d * Math.sin(a) });
    return { box: box(500, 300, 2 * r, 2 * r), points: [at(r, angle - 0.4), at(r + reach, angle), at(r, angle + 0.4)] };
  };

  it("reads a loop's side, and its reach as a share of the radius", () => {
    expect(loopLook(loop(80, 20, 0))).toEqual({ side: "right", reach: expect.closeTo(0.25, 6) });
    expect(loopLook(loop(80, 20, Math.PI)).side).toBe("left");
    expect(loopLook(loop(80, 20, -Math.PI / 2)).side).toBe("above");
    expect(loopLook(loop(80, 20, Math.PI / 4)).side).toBe("below right");
  });

  it("agrees with the same picture at another scale", () => {
    const r = measureSelfLoops(new Map([["a", loop(96, 22, 0)]]), new Map([["a", loop(80, 18, 0)]]));
    expect(r).toEqual({ loops: 1, side: 1, size: 1, offSide: [], offSize: [] });
  });

  it("names a loop on another side, and one too large or too small", () => {
    // The horse race as it was: COLORS HIDDEN above and 65% of the radius, show_graph right and 23%.
    const was = measureSelfLoops(new Map([["COLORS HIDDEN", loop(100, 65, -Math.PI / 2)]]), new Map([["COLORS HIDDEN", loop(100, 23, 0)]]));
    expect(was.side).toBe(0);
    expect(was.size).toBe(0);
    expect(was.offSide).toEqual(["COLORS HIDDEN: above, show_graph right"]);
    expect(was.offSize).toEqual(["COLORS HIDDEN: reaches 65% of the radius, show_graph 23%"]);
    expect(measureSelfLoops(new Map([["a", loop(100, 10, 0)]]), new Map([["a", loop(100, 23, 0)]])).size).toBe(0);
  });

  it("counts only loops both pictures draw", () => {
    expect(measureSelfLoops(new Map([["a", loop(80, 20, 0)]]), new Map()).loops).toBe(0);
  });
});

describe("a line against show_graph's course (#771)", () => {
  const at = (x: number, y: number): Center => ({ x, y });
  const straight = (a: Center, b: Center): LinePiece => [
    a, at(a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3), at(a.x + (2 * (b.x - a.x)) / 3, a.y + (2 * (b.y - a.y)) / 3), b,
  ];
  // show_graph's arc from a to b, over the top.
  const arc: LinePiece = [at(50, 0), at(100, -40), at(200, -40), at(250, 0)];
  const centers = new Map([["a", at(0, 0)], ["b", at(300, 0)]]);
  const boxes = (scale: number) => new Map([...centers].map(([id, c]) => [id, box(c.x * scale + 40, c.y * scale + 70, 90, 90)]));
  const scaled = (pieces: LinePiece[], scale: number) => pieces.map((c) => c.map((p) => at(p.x * scale + 40, p.y * scale + 70)) as LinePiece);
  const measure = (pieces: LinePiece[], straightened = false) =>
    measureCourses([{ ends: "a\u0000b", pieces, straightened }], boxes(1.2), [{ ends: "a\u0000b", pieces: [arc] }], centers);

  it("finds the same course, enlarged and moved, with nothing off", () => {
    const r = measure(scaled([arc], 1.2));
    expect(r).toMatchObject({ lines: 1, pieces: 1, corner: 0, off: [] });
    expect(r.stray).toBeLessThan(0.1);
  });

  it("doesn't count a course carried straight on to a smaller node as straying", () => {
    const back = straight(at(42.2, 6.2), at(50, 0)); // along the arc's own start
    expect(measureCourse([back, arc], [arc]).stray).toBeLessThan(0.2);
  });

  it("catches a corner where a straight lead-in meets the curve, as the horse race had", () => {
    const leadIn = straight(at(42, 0), at(50, 0)); // towards the centre: 39 degrees off the arc
    expect(sharpestCorner([leadIn, arc])).toBeCloseTo(38.7, 0);
    const r = measure(scaled([leadIn, arc], 1.2));
    expect(r.corner).toBeGreaterThan(COURSE_CORNER);
    expect(r.off).toEqual(["a → b: a corner of 39 degrees"]);
  });

  it("catches a line pushed off its course, unless it was straightened on purpose", () => {
    const pushed = scaled([arc], 1.2).map((c) => c.map((p) => at(p.x, p.y - 16)) as LinePiece);
    expect(measure(pushed).off).toEqual([expect.stringMatching(/^a → b: 1[456]\.\d units off show_graph's course$/)]);
    expect(measure(pushed, true).off).toEqual([]);
  });

  it("catches a line drawn in many pieces", () => {
    const [a, b] = [arc[0], arc[3]];
    const many = Array.from({ length: 22 }, (_, k) => straight(at(a.x + ((b.x - a.x) * k) / 22, 0), at(a.x + ((b.x - a.x) * (k + 1)) / 22, 0)));
    expect(many.length).toBeGreaterThan(1 + COURSE_EXTRA_PIECES);
    expect(measure(scaled(many, 1.2)).off[0]).toContain("22 pieces, show_graph 1");
  });

  it("matches two lines between the same nodes to the course each is nearest", () => {
    const under: LinePiece = [at(50, 0), at(100, 40), at(200, 40), at(250, 0)];
    const r = measureCourses(
      scaled([under, arc], 1.2).map((c) => ({ ends: "a\u0000b", pieces: [c] })),
      boxes(1.2),
      [arc, under].map((c) => ({ ends: "a\u0000b", pieces: [c] })),
      centers,
    );
    expect(r).toMatchObject({ lines: 2, off: [] });
  });
});
