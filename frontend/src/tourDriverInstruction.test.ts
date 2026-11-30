/**
 * The tour driver matches an instruction as the bar shows it (#409, #463).
 *
 * A `{key:id}` in a walkthrough reads as this platform's key (⌘Z on a Mac,
 * Ctrl+Z on Linux CI). The check that a step completed accepts "✓ Done." or
 * the next step's instruction; it once matched the next instruction's raw
 * `{key:…}` text, so a step whose action outlasted the "✓ Done." beat failed
 * on CI (Orientation 3's Inspector edit, before the Undo step).
 */
import { describe, expect, it } from "vitest";
import { shownInstruction, shownInstructionPattern } from "../e2e/tourDriver";

const UNDO = "Press Undo (or {key:history.undo}). The gain goes back to 1.";
const completed = (next: string) => new RegExp(`^(✓ Done\\.|${shownInstructionPattern(next)})$`);

describe("the tour driver reads an instruction as shown", () => {
  it("a {key:…} matches the key on either platform", () => {
    const shown = shownInstruction(UNDO) as RegExp;
    expect(shown.test("Press Undo (or Ctrl+Z). The gain goes back to 1.")).toBe(true);
    expect(shown.test("Press Undo (or ⌘Z). The gain goes back to 1.")).toBe(true);
  });

  it("completion accepts ✓ Done. or the next step as shown, key and all", () => {
    expect(completed(UNDO).test("✓ Done.")).toBe(true);
    expect(completed(UNDO).test("Press Undo (or Ctrl+Z). The gain goes back to 1.")).toBe(true);
    expect(completed(UNDO).test("Press Undo (or ⌘Z). The gain goes back to 1.")).toBe(true);
    expect(completed(UNDO).test("Something else.")).toBe(false);
  });

  it("an instruction with no key is matched literally", () => {
    const plain = "Set gain to 2 (a number). Then press Enter.";
    expect(completed(plain).test(plain)).toBe(true);
    expect(completed(plain).test("Set gain to 2 (a number)X Then press Enter.")).toBe(false);
  });
});
