import { beforeEach, describe, expect, it } from "vitest";
import { earlierLoops, useEdgeCourses } from "./edgeCoursesStore";

// #771: two nodes' self-loops keep clear of each other. Each gives way only
// to the loops before it, so placing one never sends another round again.
describe("the self-loops a loop gives way to", () => {
  beforeEach(() => useEdgeCourses.setState({ loops: {}, courses: {} }));
  const put = (id: string, node: string, d: string) => useEdgeCourses.getState().setLoop(id, { node, d });
  const before = (id: string, node: string, x = 0, y = 0) =>
    earlierLoops(useEdgeCourses.getState().loops, id, node, { x, y }, 100);

  it("are those before it, so of any two exactly one gives way", () => {
    put("2", "A", "M 10 0 C 1 1 2 2 10 20");
    put("1", "B", "M 50 0 C 1 1 2 2 50 20");
    expect(before("1", "B")).toBe("M 10 0 C 1 1 2 2 10 20");
    expect(before("2", "A")).toBe("");
  });

  it("order two loops on one node by their edges", () => {
    put("1", "A", "M 10 0 L 10 20");
    put("2", "A", "M -10 0 L -10 20");
    expect(before("1", "A")).toBe("");
    expect(before("2", "A")).toBe("M 10 0 L 10 20");
  });

  it("are only those near enough to meet it", () => {
    put("1", "A", "M 500 0 L 500 20");
    expect(before("2", "B")).toBe("");
    expect(before("2", "B", 450)).toBe("M 500 0 L 500 20");
  });

  it("keeps the store as it is when a loop hasn't changed, and forgets one that goes", () => {
    put("1", "A", "M 0 0 L 1 1");
    const was = useEdgeCourses.getState().loops;
    put("1", "A", "M 0 0 L 1 1");
    expect(useEdgeCourses.getState().loops).toBe(was);
    useEdgeCourses.getState().setLoop("1", null);
    expect(useEdgeCourses.getState().loops).toEqual({});
  });
});
