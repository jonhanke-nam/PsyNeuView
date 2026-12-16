import { describe, expect, it, vi } from "vitest";
import { asOneChange, changedPart, changingTogether, onChangedTogether, withTypedSince } from "./editorText";
import { changed, lines, randomFrom } from "./randomCode";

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

describe("what was typed, on top of an edit", () => {
  const base = "a\nb\nc\nd\n";
  it.each([
    ["a line added above a deleted one", "a\nnew\nb\nc\nd\n", "a\nb\nd\n", "a\nnew\nb\nd\n"],
    ["lines added above and below a deleted one", "new\na\nb\nc\nd\nend\n", "a\nc\nd\n", "new\na\nc\nd\nend\n"],
    ["both at the end", "a\nb\nc\nd\ntyped\n", "a\nb\nc\nd\nedit\n", "a\nb\nc\nd\nedit\ntyped\n"],
    ["the same line added by both", "a\nb\nc\nd\nx\n", "a\nb\nc\nd\nx\n", "a\nb\nc\nd\nx\n"],
    ["the same line added by both, and one more typed", "top\na\nb\nc\nd\nx\n", "a\nb\nc\nd\nx\n", "top\na\nb\nc\nd\nx\n"],
    ["a line changed beside one the edit added", "a\nB\nc\nd\n", "a\nb\nx\nc\nd\n", "a\nB\nx\nc\nd\n"],
    ["a line changed below one the edit added", "a\nb\nC\nd\n", "a\nb\nx\nc\nd\n", "a\nb\nx\nC\nd\n"],
    ["typed at the end, when the edit leaves out the last line break", "a\nb\nc\nd\n# typ", "a\nc\nd", "a\nc\nd\n# typ"],
    ["Enter at the end, the same", "a\nb\nc\nd\n\n", "a\nc\nd", "a\nc\nd\n\n"],
    ["typed elsewhere, the same", "new\na\nb\nc\nd\n", "a\nc\nd", "new\na\nc\nd"],
    ["nothing typed", base, "a\n", "a\n"],
    ["the edit changed nothing", "a\nd\n", base, "a\nd\n"],
  ])("%s: both are there", (_name, typed, edited, text) => {
    expect(withTypedSince(base, typed, edited)).toEqual({ text, clash: false });
  });

  it.each([
    ["the same line changed by both", "a = 1", "a = 3", "a = 4", "a = 3"],
    ["a line changed that the edit took out", base, "a\nb\nC\nd\n", "a\nb\nd\n", "a\nb\nC\nd\n"],
    ["a line put in between lines the edit took out", base, "a\nb\nnew\nc\nd\n", "a\nd\n", "a\nb\nnew\nc\nd\n"],
    ["the same line changed, and the edit's other change", base, "A\nb\nc\nd\n", "x\nb\nc\nD\n", "A\nb\nc\nD\n"],
  ])("%s: a clash, with the typed lines only", (_name, from, typed, edited, text) => {
    expect(withTypedSince(from, typed, edited)).toEqual({ text, clash: true });
  });

  it.each([
    ["on a blank line the edit took out", "a\n\n\n", "a\n# on\n\n", "a\nedit", "a\nedit\n# on"],
    ["between blank lines the edit took out", "a\n\n\nb\n", "a\n\n# in\n\nb\n", "a\nb\n", "a\n# in\nb\n"],
  ])("typed %s: an addition, not a clash", (_name, from, typed, edited, text) => {
    const result = withTypedSince(from, typed, edited);
    expect(result.clash).toBe(false);
    expect(result.text.replace(/\n+/g, "\n").trim()).toBe(text.trim());
  });

  it("doesn't put together code too long to compare", () => {
    const long = Array.from({ length: 5200 }, (_, i) => `v${i}`).join("\n");
    expect(withTypedSince(long, `top\n${long}`, `${long}\nend`)).toEqual({ text: `top\n${long}`, clash: true });
  });

  it("has both sides' changes exactly once, in order, or is a clash: 4000 random pairs", () => {
    const random = randomFrom(1);
    let clashes = 0;
    for (let n = 0; n < 4000; n++) {
      const from = lines(random, 12);
      const typed = changed(random, from, "typed");
      const edited = changed(random, from, "edit");
      const { text, clash } = withTypedSince(from.join("\n"), typed.join("\n"), edited.join("\n"));
      const got = text ? text.split("\n") : [];
      const where = JSON.stringify({ from, typed, edited, got });
      const gone = (side: string[]) => from.filter((l) => !side.includes(l));
      expect(new Set(got).size, where).toBe(got.length);
      if (clash) {
        clashes++;
        // Only when they do meet: no line is out of both, and none was put in where the other took lines out.
        const both = gone(typed).some((l) => !edited.includes(l));
        const inside = (a: string[], b: string[]) =>
          a.some((l, i) => !from.includes(l) && gone(b).some((g) => a.slice(0, i).includes(g)) && gone(b).some((g) => a.slice(i).includes(g)));
        expect(both || inside(typed, edited) || inside(edited, typed), where).toBe(true);
        for (const line of typed) if (!from.includes(line)) expect(got, where).toContain(line);
        continue;
      }
      const wanted = new Set([
        ...typed.filter((l) => !from.includes(l)),
        ...edited.filter((l) => !from.includes(l)),
        ...from.filter((l) => typed.includes(l) && edited.includes(l)),
      ]);
      expect(new Set(got), where).toEqual(wanted);
      for (const side of [typed, edited]) {
        expect(got.filter((l) => side.includes(l)), where).toEqual(side.filter((l) => wanted.has(l)));
      }
    }
    expect(clashes).toBeGreaterThan(300);
    expect(clashes).toBeLessThan(3700);
  });

  it("with lines that repeat, has each new line once and takes out no more than both did, or is a clash: 4000 random pairs", () => {
    const random = randomFrom(2);
    const count = (all: string[], l: string) => all.filter((x) => x === l).length;
    let together = 0;
    for (let n = 0; n < 4000; n++) {
      const from = Array.from({ length: 1 + Math.floor(random() * 9) }, () => "abc"[Math.floor(random() * 3)]);
      const typed = changed(random, from, "typed");
      const edited = changed(random, from, "edit");
      const { text, clash } = withTypedSince(from.join("\n"), typed.join("\n"), edited.join("\n"));
      if (clash) continue;
      together++;
      const got = text.split("\n");
      const where = JSON.stringify({ from, typed, edited, got });
      for (const l of [...typed, ...edited]) if (l.length > 1) expect(count(got, l), where).toBe(1);
      for (const l of "abc") {
        const [b, t, e, g] = [from, typed, edited, got].map((side) => count(side, l));
        // One that both took out counts once.
        expect(g >= t + e - b && g <= Math.min(t, e), where).toBe(true);
      }
    }
    expect(together).toBeGreaterThan(300);
  });
});
