import { describe, expect, it } from "vitest";
import { cursorWords, insertState, readOnlyTip, syncWords, SYNC_SHOWN, SYNC_WIDEST } from "./editorHeaderWords";

describe("the code editor header's words (#606)", () => {
  it("says where the cursor is in words, and 12:4 when narrow", () => {
    expect(cursorWords(12, 4, 39, false)).toEqual({ text: "Line 12, col 4", tip: "Line 12 of 39, column 4" });
    expect(cursorWords(12, 4, 39, true)).toEqual({ text: "12:4", tip: "Line 12 of 39, column 4" });
    expect(cursorWords(1, 1, null, false).tip).toBe("Line 1, column 1");
  });

  it("names the cause instead of 'sync error' (B15)", () => {
    expect(syncWords("codeError", 15).label).toBe("Error on line 15");
    expect(syncWords("codeError", null).label).toBe("Code error");
    expect(syncWords("offline", null).tip).toMatch(/Can't reach PsyNeuView's backend/);
    expect(syncWords("failed", null, "HTTP 500").tip).toMatch(/HTTP 500/);
    expect(syncWords("notSaved", null, "the model is locked").tip).toBe("Couldn't save: the model is locked");
    for (const s of SYNC_SHOWN) {
      const { label, tip } = syncWords(s, 15);
      expect(label).not.toMatch(/sync error/);
      expect(tip.length).toBeGreaterThan(0);
      // The slot is as wide as its widest word, so nothing beside it moves.
      expect(label.length).toBeLessThanOrEqual(SYNC_WIDEST.length);
    }
  });

  it("disables Insert, with the reason, on a read-only model (B1) and in a side file (B2)", () => {
    expect(insertState({ readOnly: true, reason: "lock", sourceView: true, sourceName: "m.py" })).toEqual({
      disabled: true,
      tip: "Can't insert code: the model is locked",
    });
    const side = insertState({ readOnly: false, reason: null, sourceView: false, sourceName: "m.py" });
    expect(side.disabled).toBe(true);
    expect(side.tip).toMatch(/m\.py/);
    expect(insertState({ readOnly: false, reason: null, sourceView: true, sourceName: "m.py" }).disabled).toBe(false);
  });

  it("says why a model is read only", () => {
    expect(readOnlyTip("managed")).toMatch(/^Read only: it is part of the PsyNeuLink/);
    expect(readOnlyTip(null)).toBe("Read only");
  });
});
