import { describe, expect, it } from "vitest";
import { pillNumber, shapeInWords, shortPillText, valuePillText } from "./valuePill";

describe("the value pill's words (#609)", () => {
  it("names each element and its value, no braces or colons", () => {
    const text = valuePillText([[0.91723, 0.08277]], ["response_red", "response_green"]);
    expect(text).toBe("response_red 0.917 · response_green 0.083");
    expect(text).not.toMatch(/[{}:]/);
  });

  it("shows the numbers alone with no names, without brackets", () => {
    expect(valuePillText([[1, 0]], null)).toBe("1 · 0");
    expect(valuePillText([[0.5]], null)).toBe("0.5");
    expect(valuePillText(0.12345, null)).toBe("0.123");
  });

  it("puts an element's place where its name is blank (#827)", () => {
    expect(valuePillText([[1, 2]], ["a", ""])).toBe("a 1 · 1 2");
  });

  it("keeps brackets where they show a shape", () => {
    expect(valuePillText([[1, 0], [0, 1]], null)).toBe("[[1,0],[0,1]]");
  });

  it("ignores names that don't fit the value", () => {
    expect(valuePillText([[1, 0, 0]], ["a", "b"])).toBe("1 · 0 · 0");
  });

  it("rounds to three places without trailing zeros", () => {
    expect(pillNumber(0.0828)).toBe("0.083");
    expect(pillNumber(1)).toBe("1");
    expect(pillNumber(-0.0001)).toBe("0");
  });

  it("shortens a long value with an ellipsis; the tooltip has the rest", () => {
    const long = valuePillText([[1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]], null);
    expect(long.length).toBeGreaterThan(60);
    const short = shortPillText(long);
    expect(short).toHaveLength(60);
    expect(short.endsWith("…")).toBe(true);
    expect(shortPillText("1 · 0")).toBe("1 · 0");
  });

  it("says a port's shape in words, not 'shape (2)'", () => {
    expect(shapeInWords([2])).toBe("2 values");
    expect(shapeInWords([1])).toBe("1 value");
    expect(shapeInWords([])).toBe("1 value");
    expect(shapeInWords([1, 10])).toBe("10 values");
    expect(shapeInWords([3, 4])).toBe("a 3 × 4 grid of values");
  });
});
