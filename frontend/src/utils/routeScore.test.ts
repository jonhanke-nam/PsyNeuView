import { describe, expect, it } from "vitest";
import { bestRoute, compareRoutes, controlPointsOf, flawless, lengthOf, type RouteScore } from "./routeScore";

// #597: the owner's order for lines: nothing hidden, (Like show_graph: match
// show_graph), least overlap, shortest, fewest control points.
const s = (hidden: number, overlap: number, length: number, controlPoints: number, departure?: number): RouteScore => ({
  hidden, overlap, length, controlPoints, ...(departure !== undefined ? { departure } : {}),
});

describe("the routing order", () => {
  it("puts nothing hidden first: any hidden length loses to any amount of overlap, length or bends", () => {
    expect(compareRoutes(s(0, 500, 5000, 40), s(1, 0, 10, 0))).toBeLessThan(0);
  });

  it("then least overlap, over length and bends", () => {
    expect(compareRoutes(s(0, 0, 900, 12), s(0, 3, 100, 0))).toBeLessThan(0);
  });

  it("then shortest, over bends", () => {
    expect(compareRoutes(s(0, 0, 100, 9), s(0, 0, 120, 0))).toBeLessThan(0);
  });

  it("then fewest control points", () => {
    expect(compareRoutes(s(0, 0, 100, 1), s(0, 0, 100, 3))).toBeLessThan(0);
  });

  it("puts matching show_graph between nothing hidden and overlap", () => {
    expect(compareRoutes(s(0, 30, 100, 2, 0), s(0, 0, 100, 2, 4))).toBeLessThan(0);
    expect(compareRoutes(s(0, 0, 100, 2, 9), s(2, 0, 100, 2, 0))).toBeLessThan(0);
  });

  it("calls a hair's difference in length a tie, and then the earlier candidate wins", () => {
    expect(compareRoutes(s(0, 0, 100.2, 2), s(0, 0, 100, 2))).toBe(0);
    const got = bestRoute(["first", "second"], (c) => (c === "first" ? s(0, 0, 100.2, 2) : s(0, 0, 100, 2)));
    expect(got?.best).toBe("first");
  });

  it("picks the best of several, stops at one that can't be beaten when asked, and skips the impossible", () => {
    const scores: Record<string, RouteScore | null> = { a: s(2, 0, 50, 0), b: null, c: s(0, 4, 50, 0), d: s(0, 0, 400, 3), e: s(0, 0, 10, 0) };
    expect(bestRoute(Object.keys(scores), (k) => scores[k])?.best).toBe("e");
    const seen: string[] = [];
    const got = bestRoute(Object.keys(scores), (k) => (seen.push(k), scores[k]), flawless);
    expect(got?.best).toBe("d");
    expect(seen).toEqual(["a", "b", "c", "d"]);
    expect(bestRoute([], () => s(0, 0, 0, 0))).toBeNull();
  });
});

describe("a line's length and control points", () => {
  it("counts the points a path is drawn through between its ends", () => {
    expect(controlPointsOf("M 0 0 L 10 10")).toBe(0);
    expect(controlPointsOf("M 0 0 C 1 1 2 2 3 3")).toBe(0);
    expect(controlPointsOf("M 0 0 C 1 1 2 2 3 3 C 4 4 5 5 6 6 C 7 7 8 8 9 9")).toBe(2);
    expect(controlPointsOf("M 0 0 L 10 0 Q 20 0 20 10 L 20 30")).toBe(2);
    expect(controlPointsOf("M 0 0 L 10 0 L 10 10 20 10")).toBe(2); // repeated pairs after an L
    expect(controlPointsOf("M 0 0 10 0 10 10")).toBe(1); // pairs after an M are lines
    expect(controlPointsOf("M0,0C1,1,2,2,3,3C4,4,5,5,6,6")).toBe(1);
    expect(controlPointsOf("")).toBe(0);
  });

  it("measures a polyline", () => {
    expect(lengthOf([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 10 }])).toBe(11);
  });
});
