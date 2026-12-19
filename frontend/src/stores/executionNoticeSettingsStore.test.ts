/** Settings ▸ Appearance ▸ Execution notice (#906): defaults, ranges, storage. */
import { beforeEach, describe, expect, it } from "vitest";
import {
  CLOSE_AFTER,
  FINISHED_MIN,
  NOTICE_CLOSE_AFTER_KEY,
  NOTICE_SHOW_AFTER_KEY,
  NOTICE_TENTHS_KEY,
  SHOW_AFTER,
  loadNoticeSettings,
  toSetting,
  useExecutionNoticeSettings,
} from "./executionNoticeSettingsStore";

// The suite runs on node, not jsdom: stub localStorage, as lineNodeGapStore.test.ts does.
const stored = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => (stored.has(k) ? stored.get(k)! : null),
    setItem: (k: string, v: string) => void stored.set(k, String(v)),
    removeItem: (k: string) => void stored.delete(k),
    clear: () => stored.clear(),
  },
});

describe("execution notice settings (#906)", () => {
  beforeEach(() => localStorage.clear());

  it("defaults to 0.5 s, tenths on, Finished from 5 s, closing after 10 s", () => {
    expect(loadNoticeSettings()).toEqual({ showAfterS: 0.5, tenths: true, finishedMinS: 5, closeAfterS: 10 });
  });

  it("keeps numbers inside their ranges and on their steps", () => {
    expect(toSetting("0.34", SHOW_AFTER)).toBe(0.3);
    expect(toSetting(12, SHOW_AFTER)).toBe(10);
    expect(toSetting(-1, SHOW_AFTER)).toBe(0);
    expect(toSetting(7.6, FINISHED_MIN)).toBe(8);
    expect(toSetting(1, CLOSE_AFTER)).toBe(3);
    expect(toSetting(90, CLOSE_AFTER)).toBe(60);
    expect(toSetting("", CLOSE_AFTER)).toBeNull();
    expect(toSetting("abc", CLOSE_AFTER)).toBeNull();
  });

  it("stores each choice, Never included, and reads it back", () => {
    const s = useExecutionNoticeSettings.getState();
    s.setShowAfterS(0);
    s.setTenths(false);
    s.setFinishedMinS(0);
    s.setCloseAfterS(null);
    expect(localStorage.getItem(NOTICE_SHOW_AFTER_KEY)).toBe("0");
    expect(localStorage.getItem(NOTICE_TENTHS_KEY)).toBe("no");
    expect(localStorage.getItem(NOTICE_CLOSE_AFTER_KEY)).toBe("never");
    expect(loadNoticeSettings()).toEqual({ showAfterS: 0, tenths: false, finishedMinS: 0, closeAfterS: null });
  });

  it("reads anything unrecognised as the default", () => {
    localStorage.setItem(NOTICE_SHOW_AFTER_KEY, "soon");
    localStorage.setItem(NOTICE_TENTHS_KEY, "maybe");
    localStorage.setItem(NOTICE_CLOSE_AFTER_KEY, "later");
    expect(loadNoticeSettings()).toEqual({ showAfterS: 0.5, tenths: true, finishedMinS: 5, closeAfterS: 10 });
  });
});
