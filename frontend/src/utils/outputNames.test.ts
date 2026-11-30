import { describe, expect, it } from "vitest";
import { readOutputNames } from "./outputNames";

describe("readOutputNames (#459 rename of outputLabels)", () => {
  it("reads the new outputNames key", () => {
    expect(readOutputNames({ outputNames: ["response"] })).toEqual(["response"]);
  });

  it("still reads the old outputLabels key", () => {
    expect(readOutputNames({ outputLabels: ["response"] })).toEqual(["response"]);
  });

  it("prefers the new key when both are present", () => {
    expect(readOutputNames({ outputNames: ["new"], outputLabels: ["old"] })).toEqual(["new"]);
  });

  it("is undefined when neither is present or the value is not a list", () => {
    expect(readOutputNames({})).toBeUndefined();
    expect(readOutputNames({ outputNames: "response" })).toBeUndefined();
  });
});
