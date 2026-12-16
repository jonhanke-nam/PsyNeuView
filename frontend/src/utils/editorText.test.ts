import { describe, expect, it, vi } from "vitest";
import { asOneChange, changedPart, changingTogether, onChangedTogether } from "./editorText";

describe("the part of the code that changed", () => {
  it.each([
    ["a line taken out", "a\nb\nc\n", "a\nc\n"],
    ["a line put in twice", "a\na\n", "a\na\na\n"],
    ["a word changed", "gain=1, x", "gain=2.5, x"],
    ["emptied", "abc", ""],
    ["filled", "", "abc"],
    ["all of it", "abc", "xyz"],
  ])("%s", (_name, from, to) => {
    const c = changedPart(from, to)!;
    expect(from.slice(0, c.from) + c.insert + from.slice(c.to)).toBe(to);
    expect(c.from).toBeLessThanOrEqual(c.to);
  });

  it("leaves the code around it out", () => {
    expect(changedPart("a = 1\nd = 2\nz = 3\n", "a = 1\nz = 3\n")).toEqual({ from: 6, to: 12, insert: "" });
  });

  it("is null when nothing changed", () => {
    expect(changedPart("same", "same")).toBeNull();
  });
});

it("changes made together are shown once, after the last, also when one fails", () => {
  const show = vi.fn(() => expect(changingTogether()).toBe(false));
  const off = onChangedTogether(show);
  asOneChange(() => asOneChange(() => expect(changingTogether()).toBe(true)));
  expect(show).toHaveBeenCalledOnce();
  expect(() => asOneChange(() => { throw new Error("no"); })).toThrow("no");
  expect(show).toHaveBeenCalledTimes(2);
  off();
});
