import { describe, expect, it } from "vitest";
import { functionParamsWithoutProjections } from "./InspectorPanel";

describe("a projection's function section (#570)", () => {
  it("leaves out the matrix the projection shows, so it has one box", () => {
    const fn = { matrix: "[[1,4],[2,5],[3,6]]", normalize: false, operation: "dot_product" };
    const own = { matrix: "[[10,4],[2,5],[3,6]]", learnable: true };
    expect(functionParamsWithoutProjections(fn, own)).toEqual({ normalize: false, operation: "dot_product" });
  });

  it("keeps everything when the projection shows nothing", () => {
    const fn = { matrix: "[[1]]" };
    expect(functionParamsWithoutProjections(fn, undefined)).toEqual(fn);
    expect(functionParamsWithoutProjections(undefined, {})).toEqual({});
  });
});
